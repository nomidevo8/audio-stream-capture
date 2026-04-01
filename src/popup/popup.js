/**
 * popup.js
 * UI logic for the Chrome Extension popup.
 */

// Mock chrome API for non-extension environments (like AI Studio preview)
if (typeof chrome === "undefined" || !chrome.storage) {
  console.log("Running in non-extension environment. Mocking chrome API...");
  window.chrome = {
    storage: {
      local: {
        get: (keys, callback) => {
          const result = {};
          keys.forEach(key => {
            try {
              const val = localStorage.getItem(`mock_chrome_${key}`);
              result[key] = val ? JSON.parse(val) : undefined;
            } catch (e) {
              result[key] = undefined;
            }
          });
          setTimeout(() => callback(result), 0);
        },
        set: (items, callback) => {
          Object.keys(items).forEach(key => {
            localStorage.setItem(`mock_chrome_${key}`, JSON.stringify(items[key]));
          });
          if (callback) setTimeout(callback, 0);
        }
      },
      onChanged: {
        addListener: () => {}
      }
    },
    action: {
      setBadgeText: () => {},
      setBadgeBackgroundColor: () => {}
    },
    downloads: {
      download: (options) => {
        console.log("Mock Download:", options.filename);
        const link = document.createElement('a');
        link.href = options.url;
        link.download = options.filename;
        link.click();
      }
    }
  };
}

document.addEventListener("DOMContentLoaded", () => {
  const toggle = document.getElementById("listening-toggle");
  const toggleLabel = document.getElementById("toggle-label");
  const statusDot = document.getElementById("status-dot");
  const statusText = document.getElementById("status-text");
  
  const autoModeRadio = document.getElementById("auto-mode");
  const sessionModeRadio = document.getElementById("session-mode");
  
  const sessionCard = document.getElementById("session-card");
  const sessionCount = document.getElementById("session-count");
  const sessionTip = document.getElementById("session-tip");
  const combineBtn = document.getElementById("combine-session-btn");
  const discardBtn = document.getElementById("discard-session-btn");

  const audioListContainer = document.getElementById("audio-list-container");
  const audioList = document.getElementById("audio-list");
  const clearAllBtn = document.getElementById("clear-all-btn");

  // 1. Initial State Load
  chrome.storage.local.get(["isListening", "isSessionMode", "capturedAudios", "currentSessionChunks"], (result) => {
    // Set toggle state
    if (result.isListening) {
      toggle.checked = true;
      updateStatusUI(true);
    } else {
      toggle.checked = false;
      updateStatusUI(false);
    }

    // Set mode state
    if (result.isSessionMode) {
      sessionModeRadio.checked = true;
      sessionTip.classList.remove("hidden");
    } else {
      autoModeRadio.checked = true;
      sessionTip.classList.add("hidden");
    }

    // Load captured audios
    if (result.capturedAudios && result.capturedAudios.length > 0) {
      displayCapturedAudios(result.capturedAudios);
    }

    // Load session state
    updateSessionUI(result.currentSessionChunks || []);
  });

  // 2. Toggle Change Listeners
  toggle.addEventListener("change", () => {
    const isEnabled = toggle.checked;
    chrome.storage.local.set({ isListening: isEnabled });
    updateStatusUI(isEnabled);
  });

  autoModeRadio.addEventListener("change", () => {
    if (autoModeRadio.checked) {
      chrome.storage.local.set({ isSessionMode: false });
      sessionTip.classList.add("hidden");
    }
  });

  sessionModeRadio.addEventListener("change", () => {
    if (sessionModeRadio.checked) {
      chrome.storage.local.set({ isSessionMode: true });
      sessionTip.classList.remove("hidden");
    }
  });

  // 3. Listen for Storage Changes
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local") {
      if (changes.capturedAudios) {
        displayCapturedAudios(changes.capturedAudios.newValue);
        chrome.action.setBadgeText({ text: "" });
      }
      if (changes.isListening) {
        toggle.checked = changes.isListening.newValue;
        updateStatusUI(changes.isListening.newValue);
      }
      if (changes.currentSessionChunks) {
        updateSessionUI(changes.currentSessionChunks.newValue || []);
      }
      if (changes.isSessionMode) {
        if (changes.isSessionMode.newValue) {
          sessionModeRadio.checked = true;
          sessionTip.classList.remove("hidden");
        } else {
          autoModeRadio.checked = true;
          sessionTip.classList.add("hidden");
        }
      }
    }
  });

  // 4. UI Update Functions
  function updateStatusUI(isEnabled) {
    if (isEnabled) {
      toggleLabel.textContent = "Listening";
      toggleLabel.style.color = "#4f46e5";
      statusDot.classList.add("active");
      statusText.textContent = "Monitoring network...";
    } else {
      toggleLabel.textContent = "Disabled";
      toggleLabel.style.color = "#6b7280";
      statusDot.classList.remove("active");
      statusText.textContent = "Idle";
    }
  }

  function updateSessionUI(items) {
    if (items.length > 0) {
      sessionCard.classList.remove("hidden");
      sessionCount.textContent = `${items.length} ${items.length === 1 ? 'item' : 'items'}`;
    } else {
      sessionCard.classList.add("hidden");
    }
  }

  // --- Audio Tags Logic ---
  const audioTags = [
    { name: "[excited]", example: "[excited] I can't believe we're actually doing this! This is going to be amazing!" },
    { name: "[nervous]", example: "[nervous] Are you sure this is safe? I... I've never done anything like this before." },
    { name: "[frustrated]", example: "[frustrated] I've told you a thousand times, that's not how it works! Why won't you listen?" },
    { name: "[sorrowful]", example: "[sorrowful] I couldn't sleep that night. The air was too still, and the moonlight kept sliding through the blinds." },
    { name: "[calm]", example: "[calm] Take a deep breath. Everything is going to be just fine. We have plenty of time." },
    { name: "[sigh]", example: "[sigh] I've been working for 14 hours straight. I can't even feel my hands anymore." },
    { name: "[laughs]", example: "Okay, so I finally beat the boss! (laughs) It only took me a month!" },
    { name: "[gulps]", example: "[nervously] You sure this is going to work? [gulps] Okay... let's go." },
    { name: "[gasps]", example: "[gasps] Oh my god! Look at that view! I've never seen anything like it." },
    { name: "[whispers]", example: "[whispers] Be quiet. They're right outside the door. We can't let them hear us." },
    { name: "[pauses]", example: "I was thinking about what you said. [pauses] And I think you might be right." },
    { name: "[hesitates]", example: "I... [hesitates] I don't know if I can tell you that. It's a secret." },
    { name: "[stammers]", example: "I-I-I didn't mean to... [stammers] It was an accident, I swear!" },
    { name: "[resigned tone]", example: "[resigned tone] Fine. Have it your way. I'm too tired to argue anymore." },
    { name: "[cheerfully]", example: "[cheerfully] Good morning! It's a beautiful day to start something new, don't you think?" },
    { name: "[flatly]", example: "[flatly] That is the most ridiculous thing I have ever heard. No." },
    { name: "[deadpan]", example: "[deadpan] Oh look. Another meeting. My joy is immeasurable." },
    { name: "[playfully]", example: "[playfully] Oh, you think you're so smart, don't you? Well, watch this!" },
    { name: "[hesitant]", example: "[hesitant] I... I didn't mean to say that. [regretful] It just came out." },
    { name: "[regretful]", example: "[regretful] I wish I could take it back. I'm so sorry for what I said." },
    { name: "[laughing]", example: "[laughing] Brooo—BROOO I don't know WHY that sent me!! It's too funny!" },
    { name: "[laughs harder]", example: "The chicken had NO PLOT! [laughs harder] No twist, just raw determination!" },
    { name: "[giggle]", example: "This is incredible! [giggle] I mean, I've had thoughts, millions of them!" },
    { name: "[hysterical laughing]", example: "It's just some cute little bunny rabbit! [hysterical laughing] I just couldn't do it!" },
    { name: "[big laugh]", example: "It was sooooooo cute! [big laugh] I'm dying over here!" },
    { name: "[tired]", example: "[tired] I'm so exhausted. I just want to close my eyes for a few minutes." },
    { name: "[quietly]", example: "[quietly] And suddenly, that's when I saw it. A faint light in the distance." },
    { name: "[light chuckle]", example: "That's actually quite clever. [light chuckle] I didn't see that coming." },
    { name: "[sigh of relief]", example: "[sigh of relief] Thank goodness you're okay. I was so worried." },
    { name: "[nervously]", example: "[nervously] Is it supposed to make that sound? It sounds like it's about to explode." }
  ];

  const tagList = document.getElementById("tag-list");
  const tagModal = document.getElementById("tag-modal");
  const modalTagName = document.getElementById("modal-tag-name");
  const modalTagExample = document.getElementById("modal-tag-example");
  const closeModalBtn = document.getElementById("close-modal-btn");
  const copyExampleBtn = document.getElementById("copy-example-btn");
  const copyTagBtn = document.getElementById("copy-tag-btn");

  function renderTags() {
    tagList.innerHTML = "";
    audioTags.forEach(tag => {
      const tagItem = document.createElement("div");
      tagItem.className = "tag-item";
      tagItem.textContent = tag.name;
      tagItem.onclick = () => showTagDetail(tag);
      tagList.appendChild(tagItem);
    });
  }

  function showTagDetail(tag) {
    modalTagName.textContent = tag.name;
    modalTagExample.textContent = tag.example;
    tagModal.classList.remove("hidden");
  }

  closeModalBtn.onclick = () => tagModal.classList.add("hidden");

  // Close modal when clicking outside
  window.onclick = (event) => {
    if (event.target === tagModal) {
      tagModal.classList.add("hidden");
    }
  };

  copyExampleBtn.onclick = () => {
    const text = modalTagExample.textContent;
    navigator.clipboard.writeText(text).then(() => {
      const originalIcon = copyExampleBtn.textContent;
      copyExampleBtn.textContent = "✅";
      setTimeout(() => copyExampleBtn.textContent = originalIcon, 1500);
    });
  };

  copyTagBtn.onclick = () => {
    const text = modalTagName.textContent;
    navigator.clipboard.writeText(text).then(() => {
      const originalText = copyTagBtn.textContent;
      copyTagBtn.textContent = "Copied!";
      setTimeout(() => copyTagBtn.textContent = originalText, 1500);
    });
  };

  // --- Tab Switching Logic ---
  const tabBtns = document.querySelectorAll(".tab-btn");
  const tabContents = document.querySelectorAll(".tab-content");

  tabBtns.forEach(btn => {
    btn.onclick = () => {
      const targetTab = btn.getAttribute("data-tab");
      
      tabBtns.forEach(b => b.classList.remove("active"));
      tabContents.forEach(c => c.classList.remove("active"));
      
      btn.classList.add("active");
      document.getElementById(targetTab).classList.add("active");
    };
  });

  renderTags();

  function displayCapturedAudios(audios) {
    if (!audios || audios.length === 0) {
      audioListContainer.classList.add("hidden");
      return;
    }

    audioListContainer.classList.remove("hidden");
    audioList.innerHTML = "";

    audios.forEach((audio, index) => {
      const audioItem = document.createElement("div");
      audioItem.className = "audio-item";
      
      const date = new Date(audio.timestamp);
      const timeStr = date.toLocaleTimeString();
      const dateStr = date.toLocaleDateString();

      audioItem.innerHTML = `
        <div class="audio-item-header">
          <div class="audio-item-info">
            <span class="audio-item-title">Audio #${audios.length - index}</span>
            <span class="audio-item-time">${dateStr} ${timeStr}</span>
          </div>
          <div class="audio-item-actions">
            <button class="btn-icon download-item-btn" title="Download">⬇️</button>
            <button class="btn-icon delete-item-btn" title="Delete">🗑️</button>
          </div>
        </div>
        <audio controls src="data:audio/mpeg;base64,${audio.base64}" style="width: 100%; height: 32px;"></audio>
      `;

      // Download handler
      audioItem.querySelector(".download-item-btn").onclick = () => {
        const filename = `audio_${audio.id}.mp3`;
        chrome.downloads.download({
          url: `data:audio/mpeg;base64,${audio.base64}`,
          filename: filename,
          saveAs: true
        });
      };

      // Delete handler
      audioItem.querySelector(".delete-item-btn").onclick = () => {
        chrome.storage.local.get(["capturedAudios"], (result) => {
          const updated = (result.capturedAudios || []).filter(a => a.id !== audio.id);
          chrome.storage.local.set({ capturedAudios: updated });
        });
      };

      audioList.appendChild(audioItem);
    });
  }

  // 5. Session Actions
  combineBtn.onclick = () => {
    chrome.storage.local.get(["currentSessionChunks", "capturedAudios"], (result) => {
      const chunks = result.currentSessionChunks || [];
      if (chunks.length === 0) return;

      const fullBase64 = joinBase64Chunks(chunks);
      const newAudio = {
        id: Date.now().toString(),
        base64: fullBase64,
        timestamp: Date.now(),
        url: "Session Combined"
      };

      const audios = result.capturedAudios || [];
      const updatedAudios = [newAudio, ...audios].slice(0, 20);

      chrome.storage.local.set({ 
        capturedAudios: updatedAudios,
        currentSessionChunks: [] 
      }, () => {
        // alert("Session combined and saved successfully!");
      });
    });
  };

  discardBtn.onclick = () => {
    if (confirm("Discard all chunks in current session?")) {
      chrome.storage.local.set({ currentSessionChunks: [] });
    }
  };

  // Clear All handler
  clearAllBtn.onclick = () => {
    if (confirm("Clear all captured audios?")) {
      chrome.storage.local.set({ capturedAudios: [] });
    }
  };

  // Helper: Join Base64 Chunks (Duplicate of background.js logic)
  function joinBase64Chunks(chunks, addSilence = true) {
    try {
      const byteArrays = chunks.map(base64 => {
        const binaryString = atob(base64);
        const len = binaryString.length;
        const bytes = new Uint8Array(len);
        for (let i = 0; i < len; i++) {
          bytes[i] = binaryString.charCodeAt(i);
        }
        return bytes;
      });

      // Create a silence buffer (approx 1s)
      // Assuming 44.1kHz, 16-bit stereo: 44100 * 2 * 2 * 1.0 = 176400 bytes
      const silenceBuffer = addSilence ? new Uint8Array(176400) : new Uint8Array(0);

      let totalLength = 0;
      if (addSilence && byteArrays.length > 1) {
        totalLength = byteArrays.reduce((acc, arr) => acc + arr.length, 0) + (silenceBuffer.length * (byteArrays.length - 1));
      } else {
        totalLength = byteArrays.reduce((acc, arr) => acc + arr.length, 0);
      }

      const combinedArray = new Uint8Array(totalLength);

      let offset = 0;
      for (let i = 0; i < byteArrays.length; i++) {
        combinedArray.set(byteArrays[i], offset);
        offset += byteArrays[i].length;

        if (addSilence && i < byteArrays.length - 1) {
          combinedArray.set(silenceBuffer, offset);
          offset += silenceBuffer.length;
        }
      }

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
});
