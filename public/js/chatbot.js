/**
 * SadakSuchna Sahayak - Gemini AI Chatbot Client
 */
(function () {
  // Prevent duplicate initialization
  if (window.__ssChatbotInitialized) return;
  window.__ssChatbotInitialized = true;

  const conversationHistory = [];

  // Build and inject UI
  function initChatbotUI() {
    const launcher = document.createElement('div');
    launcher.id = 'ss-chat-launcher';
    launcher.setAttribute('title', 'SadakSuchna Sahayak AI');
    launcher.innerHTML = `
      <div class="ss-launcher-pulse"></div>
      <i class="bi bi-robot" style="font-size: 26px;"></i>
      <span class="ss-launcher-badge">AI</span>
    `;

    const chatWindow = document.createElement('div');
    chatWindow.id = 'ss-chat-window';
    chatWindow.innerHTML = `
      <div class="ss-chat-header">
        <div class="ss-chat-header-info">
          <div class="ss-chat-avatar">
            <i class="bi bi-signpost-split-fill"></i>
          </div>
          <div>
            <div class="ss-chat-title">SadakSuchna Sahayak</div>
            <div class="ss-chat-status">
              <span class="ss-chat-status-dot"></span>
              <span>Gemini AI • Haryana Roads</span>
            </div>
          </div>
        </div>
        <button class="ss-chat-close-btn" id="ss-chat-close" title="Close chat">
          <i class="bi bi-x-lg"></i>
        </button>
      </div>

      <div class="ss-chat-chips">
        <span class="ss-chat-chip" data-query="How do I report a pothole or road issue?">Report Help</span>
        <span class="ss-chat-chip" data-query="Show grievance statistics for Faridabad district">Faridabad Stats</span>
        <span class="ss-chat-chip" data-query="Show my submitted complaints">My Complaints</span>
        <span class="ss-chat-chip" data-query="What is the role of PWD vs Municipal Corporation?">PWD vs Municipal</span>
      </div>

      <div class="ss-chat-body" id="ss-chat-messages">
        <div class="ss-msg-row bot">
          <div class="ss-msg-bubble">
            <strong>नमस्ते! I am SadakSuchna Sahayak 🛣️</strong>
            <p style="margin-top:4px;">I can help you check live complaint status, view district road statistics, track your submissions, or answer civic road questions in <strong>English, Hindi (हिंदी), or Hinglish</strong>.</p>
            <p style="margin-bottom:0; font-size:11px; opacity:0.8;">💡 Tip: Type your complaint ID (e.g. <code>SS-12345</code>) to track it instantly!</p>
          </div>
        </div>
      </div>

      <form class="ss-chat-footer" id="ss-chat-form">
        <input type="text" class="ss-chat-input" id="ss-chat-input" placeholder="Ask about complaints, status, or road issues..." autocomplete="off" />
        <button type="submit" class="ss-chat-send-btn" id="ss-chat-send" title="Send">
          <i class="bi bi-send-fill"></i>
        </button>
      </form>
    `;

    document.body.appendChild(launcher);
    document.body.appendChild(chatWindow);

    // Event listeners
    launcher.addEventListener('click', () => {
      chatWindow.classList.toggle('open');
      if (chatWindow.classList.contains('open')) {
        document.getElementById('ss-chat-input').focus();
      }
    });

    document.getElementById('ss-chat-close').addEventListener('click', () => {
      chatWindow.classList.remove('open');
    });

    // Quick chips
    document.querySelectorAll('.ss-chat-chip').forEach(chip => {
      chip.addEventListener('click', () => {
        const query = chip.getAttribute('data-query');
        if (query) {
          sendMessage(query);
        }
      });
    });

    // Form submit
    document.getElementById('ss-chat-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const input = document.getElementById('ss-chat-input');
      const text = input.value.trim();
      if (!text) return;
      input.value = '';
      sendMessage(text);
    });
  }

  // Simple Markdown to HTML formatter
  function formatMarkdown(text) {
    if (!text) return '';
    let html = text
      // Escape basic html
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      // Bold
      .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
      // Inline code
      .replace(/`([^`]+)`/g, '<code style="background:rgba(0,0,0,0.06);padding:2px 4px;border-radius:4px;font-size:90%;">$1</code>');

    // Split paragraphs and lists
    const lines = html.split('\n');
    let inList = false;
    let result = '';

    for (let line of lines) {
      const trimmed = line.trim();
      if (trimmed.startsWith('- ') || trimmed.startsWith('• ') || trimmed.startsWith('* ')) {
        if (!inList) {
          result += '<ul>';
          inList = true;
        }
        result += `<li>${trimmed.substring(2)}</li>`;
      } else {
        if (inList) {
          result += '</ul>';
          inList = false;
        }
        if (trimmed.length > 0) {
          result += `<p>${trimmed}</p>`;
        }
      }
    }
    if (inList) result += '</ul>';

    return result || html;
  }

  function appendMessage(role, text) {
    const container = document.getElementById('ss-chat-messages');
    const row = document.createElement('div');
    row.className = `ss-msg-row ${role}`;

    const bubble = document.createElement('div');
    bubble.className = 'ss-msg-bubble';

    if (role === 'user') {
      bubble.textContent = text;
    } else {
      bubble.innerHTML = formatMarkdown(text);
    }

    row.appendChild(bubble);
    container.appendChild(row);
    container.scrollTop = container.scrollHeight;
  }

  function showTypingIndicator() {
    const container = document.getElementById('ss-chat-messages');
    const row = document.createElement('div');
    row.className = 'ss-msg-row bot';
    row.id = 'ss-typing-row';
    row.innerHTML = `
      <div class="ss-typing-indicator">
        <span class="ss-typing-dot"></span>
        <span class="ss-typing-dot"></span>
        <span class="ss-typing-dot"></span>
      </div>
    `;
    container.appendChild(row);
    container.scrollTop = container.scrollHeight;
  }

  function hideTypingIndicator() {
    const ind = document.getElementById('ss-typing-row');
    if (ind) ind.remove();
  }

  async function sendMessage(text) {
    appendMessage('user', text);
    conversationHistory.push({ role: 'user', text });

    const sendBtn = document.getElementById('ss-chat-send');
    const input = document.getElementById('ss-chat-input');
    if (sendBtn) sendBtn.disabled = true;
    if (input) input.disabled = true;

    showTypingIndicator();

    // Check for user token in localStorage
    const token = localStorage.getItem('userToken') || localStorage.getItem('token') || '';
    const headers = {
      'Content-Type': 'application/json'
    };
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    try {
      const res = await fetch('/api/chatbot/message', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          message: text,
          history: conversationHistory
        })
      });

      const data = await res.json();
      hideTypingIndicator();

      if (res.ok && data.success) {
        appendMessage('bot', data.reply);
        conversationHistory.push({ role: 'model', text: data.reply });
      } else {
        appendMessage('bot', data.message || '⚠️ Sorry, could not process your request at the moment.');
      }
    } catch (err) {
      hideTypingIndicator();
      console.error('Chat error:', err);
      appendMessage('bot', '⚠️ Could not connect to the server. Please check your connection.');
    } finally {
      if (sendBtn) sendBtn.disabled = false;
      if (input) {
        input.disabled = false;
        input.focus();
      }
    }
  }

  // Initialize once DOM is ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initChatbotUI);
  } else {
    initChatbotUI();
  }
})();
