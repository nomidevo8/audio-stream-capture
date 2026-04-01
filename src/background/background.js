/**
 * background.js
 * Core logic for network interception using chrome.debugger API.
 */

let isListening = false;
let isSessionMode = false;
const TARGET_URL_PART = "/anonymous";

// Load initial state
chrome.storage.local.get(["isListening", "isSessionMode"], (result) => {
  isListening = !!result.isListening;
  isSessionMode = !!result.isSessionMode;
  if (isListening) {
    attachToAllTabs();
  }
});

// Listen for toggle changes from popup
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local") {
    if (changes.isListening) {
      isListening = changes.isListening.newValue;
      if (isListening) {
        attachToAllTabs();
      } else {
        detachFromAllTabs();
      }
    }
    if (changes.isSessionMode) {
      isSessionMode = changes.isSessionMode.newValue;
    }
  }
});

// Attach debugger to all existing tabs
function attachToAllTabs() {
  chrome.tabs.query({}, (tabs) => {
    tabs.forEach((tab) => {
      if (tab.url && tab.url.startsWith("http")) {
        attachDebugger(tab.id);
      }
    });
  });
}

// Detach debugger from all tabs
function detachFromAllTabs() {
  chrome.debugger.getTargets((targets) => {
    targets.forEach((target) => {
      if (target.attached && target.tabId) {
        chrome.debugger.detach({ tabId: target.tabId });
      }
    });
  });
}

// Attach debugger to a specific tab
function attachDebugger(tabId) {
  chrome.debugger.attach({ tabId }, "1.2", () => {
    if (chrome.runtime.lastError) {
      console.warn("Debugger attach error:", chrome.runtime.lastError.message);
      return;
    }
    chrome.debugger.sendCommand({ tabId }, "Network.enable");
  });
}

// Listen for new tabs to attach debugger if listening is ON
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (isListening && changeInfo.status === "complete" && tab.url && tab.url.startsWith("http")) {
    attachDebugger(tabId);
  }
});

// Keep track of requests we want to capture
const pendingRequests = new Map();

// Handle debugger events
chrome.debugger.onEvent.addListener((source, method, params) => {
  if (!isListening) return;

  const tabId = source.tabId;
  const requestId = params.requestId;

  // 1. Detect the target response
  if (method === "Network.responseReceived") {
    const { url } = params.response;
    if (url.includes(TARGET_URL_PART)) {
      // Store this requestId to process when loading is finished
      pendingRequests.set(requestId, { tabId, url });
    }
  }

  // 2. Wait until the body is fully loaded
  if (method === "Network.loadingFinished") {
    if (pendingRequests.has(requestId)) {
      const { url } = pendingRequests.get(requestId);
      pendingRequests.delete(requestId);

      // Now it is safe to retrieve the response body
      chrome.debugger.sendCommand({ tabId }, "Network.getResponseBody", { requestId }, (result) => {
        if (chrome.runtime.lastError) {
          // If it still fails, it might be a 404 or empty response
          console.warn("Could not get body for:", url, chrome.runtime.lastError.message);
          return;
        }

        if (result && result.body) {
          try {
            const bodyText = result.body.trim();
            
            // Helper to extract multiple JSON objects from a single string
            const extractJsonObjects = (str) => {
              const objs = [];
              let braceCount = 0;
              let start = -1;
              for (let i = 0; i < str.length; i++) {
                if (str[i] === '{') {
                  if (braceCount === 0) start = i;
                  braceCount++;
                } else if (str[i] === '}') {
                  braceCount--;
                  if (braceCount === 0 && start !== -1) {
                    objs.push(str.substring(start, i + 1));
                  }
                }
              }
              return objs;
            };

            const jsonStrings = extractJsonObjects(bodyText);
            
            // Collect all base64 chunks from this response
            const audioChunks = [];

            for (const jsonStr of jsonStrings) {
              try {
                const data = JSON.parse(jsonStr);
                if (data.audio_base64) {
                  audioChunks.push(data.audio_base64);
                }
              } catch (innerError) {
                console.warn("Failed to parse individual JSON chunk", innerError);
              }
            }

            if (audioChunks.length > 0) {
              // Join chunks from THIS specific response without silence
              const joinedResponse = joinBase64Chunks(audioChunks, false);

              if (isSessionMode) {
                // SESSION MODE: Append the joined response to current session
                chrome.storage.local.get(["currentSessionChunks"], (result) => {
                  const sessionChunks = result.currentSessionChunks || [];
                  const updatedSession = [...sessionChunks, joinedResponse];
                  chrome.storage.local.set({ currentSessionChunks: updatedSession });
                  console.log(`Session Mode: Appended 1 joined response. Total items: ${updatedSession.length}`);
                });
              } else {
                // AUTO-JOIN MODE: Save the joined response immediately
                console.log(`Auto-Join Mode: Saving joined response...`);
                chrome.storage.local.get(["capturedAudios"], (result) => {
                  const audios = result.capturedAudios || [];
                  const newAudio = {
                    id: Date.now().toString(),
                    base64: joinedResponse,
                    timestamp: Date.now(),
                    url: url
                  };
                  const updatedAudios = [newAudio, ...audios].slice(0, 20);
                  chrome.storage.local.set({ capturedAudios: updatedAudios });
                });
              }

              chrome.action.setBadgeText({ text: "NEW" });
              chrome.action.setBadgeBackgroundColor({ color: "#4CAF50" });
            }

          } catch (e) {
            console.error("Critical error processing response body", e);
          }
        }
      });
    }
  }

  // Cleanup if request failed
  if (method === "Network.loadingFailed") {
    pendingRequests.delete(requestId);
  }
});

/**
 * Correctly joins multiple base64 strings into one.
 * Decodes each to binary, concatenates, then re-encodes.
 * Adds a small silence gap between chunks if requested.
 */
function joinBase64Chunks(chunks, addSilence = true) {
  try {
    // 1. Convert each base64 chunk to a Uint8Array
    const byteArrays = chunks.map(base64 => {
      const binaryString = atob(base64);
      const len = binaryString.length;
      const bytes = new Uint8Array(len);
      for (let i = 0; i < len; i++) {
        bytes[i] = binaryString.charCodeAt(i);
      }
      return bytes;
    });

    // 2. Create a silence buffer (approx 1s)
    // Assuming 44.1kHz, 16-bit stereo: 44100 * 2 * 2 * 1.0 = 176400 bytes
    // We'll use a generic buffer of zeros that works for most PCM streams
    const silenceBuffer = addSilence ? new Uint8Array(176400) : new Uint8Array(0);

    // 3. Calculate total length including silence between chunks
    let totalLength = 0;
    if (addSilence && byteArrays.length > 1) {
      totalLength = byteArrays.reduce((acc, arr) => acc + arr.length, 0) + (silenceBuffer.length * (byteArrays.length - 1));
    } else {
      totalLength = byteArrays.reduce((acc, arr) => acc + arr.length, 0);
    }

    const combinedArray = new Uint8Array(totalLength);

    // 4. Copy each array into the combined array with silence in between
    let offset = 0;
    for (let i = 0; i < byteArrays.length; i++) {
      combinedArray.set(byteArrays[i], offset);
      offset += byteArrays[i].length;

      if (addSilence && i < byteArrays.length - 1) {
        combinedArray.set(silenceBuffer, offset);
        offset += silenceBuffer.length;
      }
    }

    // 5. Convert combined array back to base64
    let binary = "";
    const chunkSize = 8192;
    for (let i = 0; i < combinedArray.length; i += chunkSize) {
      const subArray = combinedArray.subarray(i, i + chunkSize);
      binary += String.fromCharCode.apply(null, subArray);
    }
    
    return btoa(binary);
  } catch (err) {
    console.error("Error joining base64 chunks:", err);
    return chunks[0];
  }
}

// Detach debugger when extension is suspended or disabled
chrome.runtime.onSuspend.addListener(() => {
  detachFromAllTabs();
});

// Handle cases where the debugger is detached by the user or another process (like DevTools)
chrome.debugger.onDetach.addListener((source, reason) => {
  console.log(`Debugger detached from tab ${source.tabId}. Reason: ${reason}`);
  // You could optionally try to re-attach here if the reason isn't "canceled_by_user"
});
