// Jaguar Message - Main Application
const socket = io();

// State Management
let currentUser = null;
let selectedUser = null;
let typingTimeout = null;
let isTyping = false;

// DOM Elements
const authScreen = document.getElementById('authScreen');
const mainApp = document.getElementById('mainApp');
const loginForm = document.getElementById('loginForm');
const registerForm = document.getElementById('registerForm');
const successOverlay = document.getElementById('successOverlay');
const successMessage = document.getElementById('successMessage');

const menuBtn = document.getElementById('menuBtn');
const dropdownMenu = document.getElementById('dropdownMenu');
const settingsBtn = document.getElementById('settingsBtn');
const profileModal = document.getElementById('profileModal');
const closeProfileModal = document.getElementById('closeProfileModal');
const profileForm = document.getElementById('profileForm');
const avatarPreview = document.getElementById('avatarPreview');
const avatarInput = document.getElementById('avatarInput');
const profileDisplayName = document.getElementById('profileDisplayName');

const searchInput = document.getElementById('searchInput');
const searchResults = document.getElementById('searchResults');
const conversationsList = document.getElementById('conversationsList');

const chatArea = document.getElementById('chatArea');
const chatHeader = document.querySelector('.chat-header');
const chatBack = document.querySelector('.chat-back');
const chatUserInfo = document.querySelector('.chat-user-info');
const chatDropdown = document.getElementById('chatDropdown');
const clearChatBtn = document.getElementById('clearChatBtn');
const blockUserBtn = document.getElementById('blockUserBtn');

const messagesContainer = document.querySelector('.messages-container');
const typingIndicator = document.querySelector('.typing-indicator');
const chatInputContainer = document.querySelector('.chat-input-container');
const chatInput = document.querySelector('.chat-input');
const sendBtn = document.querySelector('.send-btn');
const blockedInputOverlay = document.querySelector('.blocked-input-overlay');

const blockedModal = document.getElementById('blockedModal');
const closeBlockedModal = document.getElementById('closeBlockedModal');

// ===== AUTH FUNCTIONS =====

// Switch between login and register forms
document.querySelectorAll('.auth-switch a').forEach(link => {
  link.addEventListener('click', (e) => {
    e.preventDefault();
    const form = e.target.dataset.form;
    document.querySelectorAll('.auth-form').forEach(f => f.classList.remove('active'));
    document.getElementById(form + 'Form').classList.add('active');
  });
});

// Show success animation
function showSuccess(message, callback) {
  successMessage.textContent = message;
  successOverlay.classList.add('show');
  
  setTimeout(() => {
    successOverlay.classList.remove('show');
    if (callback) callback();
  }, 1800);
}

// Show toast notification
function showToast(message, type = 'error') {
  let toast = document.querySelector('.toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.className = 'toast';
    document.body.appendChild(toast);
  }
  
  toast.textContent = message;
  toast.className = `toast ${type} show`;
  
  setTimeout(() => {
    toast.classList.remove('show');
  }, 3000);
}

// Register
registerForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  
  const username = document.getElementById('regUsername').value.trim();
  const displayName = document.getElementById('regDisplayName').value.trim();
  const password = document.getElementById('regPassword').value;
  
  try {
    const res = await fetch('/api/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, displayName, password })
    });
    
    const data = await res.json();
    
    if (!res.ok) {
      showToast(data.error || 'Terjadi kesalahan');
      return;
    }
    
    showSuccess('Registrasi Berhasil!', () => {
      document.querySelectorAll('.auth-form').forEach(f => f.classList.remove('active'));
      loginForm.classList.add('active');
      registerForm.reset();
    });
  } catch (error) {
    showToast('Terjadi kesalahan jaringan');
  }
});

// Login
loginForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  
  const username = document.getElementById('loginUsername').value.trim();
  const password = document.getElementById('loginPassword').value;
  
  try {
    const res = await fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password })
    });
    
    const data = await res.json();
    
    if (!res.ok) {
      showToast(data.error || 'Terjadi kesalahan');
      return;
    }
    
    currentUser = data.user;
    
    showSuccess('Login Berhasil!', () => {
      authScreen.style.display = 'none';
      mainApp.classList.remove('hidden');
      
      // Connect socket
      socket.emit('user:connect', currentUser.id);
      
      // Load conversations
      loadConversations();
      
      // Setup profile
      setupProfile();
    });
  } catch (error) {
    showToast('Terjadi kesalahan jaringan');
  }
});

// ===== PROFILE FUNCTIONS =====

function setupProfile() {
  profileDisplayName.value = currentUser.display_name;
  
  const avatarImg = avatarPreview.querySelector('img');
  avatarImg.src = currentUser.avatar || '/default-avatar.svg';
}

// Toggle dropdown menu
menuBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  dropdownMenu.classList.toggle('show');
  chatDropdown.classList.remove('show');
});

// Settings button
settingsBtn.addEventListener('click', () => {
  dropdownMenu.classList.remove('show');
  profileModal.classList.remove('hidden');
});

// Close profile modal
closeProfileModal.addEventListener('click', () => {
  profileModal.classList.add('hidden');
});

// Avatar upload
avatarPreview.addEventListener('click', () => {
  avatarInput.click();
});

avatarInput.addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (file) {
    const reader = new FileReader();
    reader.onload = (e) => {
      avatarPreview.querySelector('img').src = e.target.result;
    };
    reader.readAsDataURL(file);
  }
});

// Save profile
profileForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  
  const formData = new FormData();
  formData.append('displayName', profileDisplayName.value);
  
  if (avatarInput.files[0]) {
    formData.append('avatar', avatarInput.files[0]);
  }
  
  try {
    const res = await fetch(`/api/profile/${currentUser.id}`, {
      method: 'PUT',
      body: formData
    });
    
    const data = await res.json();
    
    if (data.success) {
      currentUser = data.user;
      showToast('Profil berhasil diperbarui', 'success');
      profileModal.classList.add('hidden');
    }
  } catch (error) {
    showToast('Terjadi kesalahan');
  }
});

// ===== SEARCH FUNCTIONS =====

let searchDebounce;

searchInput.addEventListener('input', (e) => {
  clearTimeout(searchDebounce);
  const query = e.target.value.trim();
  
  if (!query.startsWith('@')) {
    searchResults.classList.remove('show');
    return;
  }
  
  searchDebounce = setTimeout(async () => {
    if (query.length < 2) {
      searchResults.classList.remove('show');
      return;
    }
    
    try {
      const res = await fetch(`/api/search?q=${encodeURIComponent(query)}&userId=${currentUser.id}`);
      const data = await res.json();
      
      if (data.users.length > 0) {
        renderSearchResults(data.users);
        searchResults.classList.add('show');
      } else {
        searchResults.innerHTML = '<div class="search-result-item"><span>Tidak ada hasil</span></div>';
        searchResults.classList.add('show');
      }
    } catch (error) {
      console.error(error);
    }
  }, 300);
});

function renderSearchResults(users) {
  searchResults.innerHTML = users.map(user => `
    <div class="search-result-item" data-user='${JSON.stringify(user)}'>
      <div class="search-result-avatar">
        ${user.avatar ? `<img src="${user.avatar}" alt="${user.display_name}">` : user.display_name.charAt(0).toUpperCase()}
        <span class="status-indicator ${user.status}"></span>
      </div>
      <div class="search-result-info">
        <h4>${user.display_name}</h4>
        <span>@${user.username}</span>
      </div>
    </div>
  `).join('');
  
  // Add click handlers
  document.querySelectorAll('.search-result-item').forEach(item => {
    item.addEventListener('click', () => {
      const user = JSON.parse(item.dataset.user);
      startConversation(user);
      searchInput.value = '';
      searchResults.classList.remove('show');
    });
  });
}

// Close search results on outside click
document.addEventListener('click', (e) => {
  if (!searchInput.contains(e.target) && !searchResults.contains(e.target)) {
    searchResults.classList.remove('show');
  }
});

// ===== CONVERSATION FUNCTIONS =====

async function loadConversations() {
  try {
    const res = await fetch(`/api/conversations/${currentUser.id}`);
    const data = await res.json();
    
    if (data.conversations.length > 0) {
      renderConversations(data.conversations);
    } else {
      conversationsList.innerHTML = `
        <div class="empty-state">
          <svg width="80" height="80" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1">
            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
          </svg>
          <p>Belum ada percakapan</p>
          <span>Cari teman dengan @username untuk memulai chat</span>
        </div>
      `;
    }
  } catch (error) {
    console.error(error);
  }
}

function renderConversations(conversations) {
  conversationsList.innerHTML = conversations.map(conv => `
    <div class="conversation-item" data-user-id="${conv.user_id}" data-conversation='${JSON.stringify(conv)}'>
      <div class="conversation-avatar">
        ${conv.avatar ? `<img src="${conv.avatar}" alt="${conv.display_name}">` : conv.display_name.charAt(0).toUpperCase()}
        <span class="status-indicator ${conv.status || 'offline'}"></span>
      </div>
      <div class="conversation-info">
        <h4>${conv.display_name}</h4>
        <p>${conv.last_message || 'Belum ada pesan'}</p>
      </div>
      <div class="conversation-meta">
        ${conv.last_message_time ? `<span class="conversation-time">${formatTime(conv.last_message_time)}</span>` : ''}
      </div>
    </div>
  `).join('');
  
  // Add click handlers
  document.querySelectorAll('.conversation-item').forEach(item => {
    item.addEventListener('click', () => {
      const userId = item.dataset.userId;
      const conv = JSON.parse(item.dataset.conversation);
      openChat(userId, conv);
    });
  });
}

function formatTime(dateStr) {
  const date = new Date(dateStr);
  const now = new Date();
  const diff = now - date;
  
  if (diff < 86400000 && date.getDate() === now.getDate()) {
    return date.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
  } else if (diff < 172800000) {
    return 'Kemarin';
  } else {
    return date.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
  }
}

async function startConversation(user) {
  selectedUser = user;
  
  // Check if conversation already exists
  let existingConv = document.querySelector(`.conversation-item[data-user-id="${user.id}"]`);
  
  if (!existingConv) {
    // Create new conversation item
    const convData = {
      user_id: user.id,
      display_name: user.display_name,
      avatar: user.avatar,
      status: user.status,
      last_message: ''
    };
    
    const convItem = document.createElement('div');
    convItem.className = 'conversation-item active';
    convItem.dataset.userId = user.id;
    convItem.dataset.conversation = JSON.stringify(convData);
    convItem.innerHTML = `
      <div class="conversation-avatar">
        ${user.avatar ? `<img src="${user.avatar}" alt="${user.display_name}">` : user.display_name.charAt(0).toUpperCase()}
        <span class="status-indicator ${user.status || 'offline'}"></span>
      </div>
      <div class="conversation-info">
        <h4>${user.display_name}</h4>
        <p>Belum ada pesan</p>
      </div>
    `;
    
    conversationsList.insertBefore(convItem, conversationsList.firstChild);
    
    convItem.addEventListener('click', () => {
      openChat(user.id, convData);
    });
  }
  
  openChat(user.id, user);
}

async function openChat(userId, userData) {
  selectedUser = userData;
  
  // Update active state
  document.querySelectorAll('.conversation-item').forEach(item => {
    item.classList.remove('active');
  });
  
  const activeItem = document.querySelector(`.conversation-item[data-user-id="${userId}"]`);
  if (activeItem) {
    activeItem.classList.add('active');
  }
  
  // Check block status
  const blockRes = await fetch(`/api/block-status/${currentUser.id}/${userId}`);
  const blockData = await blockRes.json();
  
  // Load messages
  const res = await fetch(`/api/messages/${currentUser.id}/${userId}`);
  const data = await res.json();
  
  // Update chat header
  document.querySelector('.chat-header h3').textContent = userData.display_name;
  document.querySelector('.chat-user-status').innerHTML = `
    <span class="status-dot ${userData.status || 'offline'}"></span>
    <span class="status-text">${userData.status === 'online' ? 'Online' : 'Offline'}</span>
  `;
  
  chatHeader.classList.add('show');
  messagesContainer.classList.add('show');
  
  // Show/hide input based on block status
  if (blockData.blockedByThem) {
    chatInputContainer.classList.remove('show');
    blockedInputOverlay.classList.add('show');
  } else if (blockData.blockedByMe) {
    chatInputContainer.classList.remove('show');
    blockedInputOverlay.classList.remove('show');
  } else {
    chatInputContainer.classList.add('show');
    blockedInputOverlay.classList.remove('show');
  }
  
  // Hide placeholder
  document.querySelector('.chat-placeholder').style.display = 'none';
  
  // Render messages
  renderMessages(data.messages, data.isBlocked);
  
  // Mark as read
  socket.emit('message:read', { senderId: userId, receiverId: currentUser.id });
}

function renderMessages(messages, isBlocked) {
  messagesContainer.innerHTML = '';
  
  messages.forEach(msg => {
    const isSent = msg.sender_id === currentUser.id;
    const messageEl = document.createElement('div');
    messageEl.className = `message ${isSent ? 'sent' : 'received'}`;
    messageEl.dataset.messageId = msg.id;
    
    let statusIcon = '';
    if (isSent) {
      if (isBlocked) {
        // Single check for blocked
        statusIcon = `
          <div class="message-status">
            <svg viewBox="0 0 16 16" fill="currentColor">
              <path d="M13.78 4.22a.75.75 0 010 1.06l-7.25 7.25a.75.75 0 01-1.06 0L2.22 9.28a.75.75 0 011.06-1.06L6 10.94l6.72-6.72a.75.75 0 011.06 0z"/>
            </svg>
          </div>
        `;
      } else if (msg.status === 'read') {
        // Blue double check
        statusIcon = `
          <div class="message-status read">
            <svg viewBox="0 0 16 16" fill="currentColor">
              <path d="M11.78 4.22a.75.75 0 010 1.06l-5.25 5.25a.75.75 0 01-1.06 0L2.22 7.28a.75.75 0 011.06-1.06L6 8.94l4.72-4.72a.75.75 0 011.06 0z"/>
              <path d="M15.28 4.22a.75.75 0 010 1.06l-7.5 7.5a.75.75 0 01-1.06-1.06l7.5-7.5a.75.75 0 011.06 0z"/>
            </svg>
          </div>
        `;
      } else {
        // Gray double check
        statusIcon = `
          <div class="message-status delivered">
            <svg viewBox="0 0 16 16" fill="currentColor">
              <path d="M11.78 4.22a.75.75 0 010 1.06l-5.25 5.25a.75.75 0 01-1.06 0L2.22 7.28a.75.75 0 011.06-1.06L6 8.94l4.72-4.72a.75.75 0 011.06 0z"/>
              <path d="M15.28 4.22a.75.75 0 010 1.06l-7.5 7.5a.75.75 0 01-1.06-1.06l7.5-7.5a.75.75 0 011.06 0z"/>
            </svg>
          </div>
        `;
      }
    }
    
    messageEl.innerHTML = `
      <div class="message-content">${escapeHtml(msg.content)}</div>
      <div class="message-meta">
        <span class="message-time">${formatTime(msg.created_at)}</span>
        ${statusIcon}
      </div>
    `;
    
    messagesContainer.appendChild(messageEl);
  });
  
  // Scroll to bottom
  messagesContainer.scrollTop = messagesContainer.scrollHeight;
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

// ===== CHAT DROPDOWN =====

chatUserInfo.addEventListener('click', (e) => {
  e.stopPropagation();
  chatDropdown.classList.toggle('show');
  dropdownMenu.classList.remove('show');
});

// Clear chat
clearChatBtn.addEventListener('click', async () => {
  if (!selectedUser) return;
  
  try {
    const res = await fetch(`/api/chat/${currentUser.id}/${selectedUser.user_id || selectedUser.id}`, {
      method: 'DELETE'
    });
    
    if (res.ok) {
      messagesContainer.innerHTML = '';
      chatDropdown.classList.remove('show');
      showToast('Chat berhasil dibersihkan', 'success');
      loadConversations();
    }
  } catch (error) {
    showToast('Terjadi kesalahan');
  }
});

// Block user
blockUserBtn.addEventListener('click', async () => {
  if (!selectedUser) return;
  
  try {
    const res = await fetch('/api/block', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        blockerId: currentUser.id,
        blockedId: selectedUser.user_id || selectedUser.id
      })
    });
    
    if (res.ok) {
      chatDropdown.classList.remove('show');
      chatInputContainer.classList.remove('show');
      blockedInputOverlay.classList.remove('show');
      
      // Remove conversation from list
      const convItem = document.querySelector(`.conversation-item[data-user-id="${selectedUser.user_id || selectedUser.id}"]`);
      if (convItem) {
        convItem.remove();
      }
      
      // Notify blocked user
      socket.emit('user:blocked', {
        blockerId: currentUser.id,
        blockedId: selectedUser.user_id || selectedUser.id
      });
      
      showToast('Pengguna berhasil diblokir', 'success');
      
      // Reset chat
      resetChat();
    }
  } catch (error) {
    showToast('Terjadi kesalahan');
  }
});

// Close dropdowns on outside click
document.addEventListener('click', () => {
  dropdownMenu.classList.remove('show');
  chatDropdown.classList.remove('show');
});

// ===== SEND MESSAGE =====

sendBtn.addEventListener('click', sendMessage);

chatInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    sendMessage();
  }
});

function sendMessage() {
  const content = chatInput.value.trim();
  if (!content || !selectedUser) return;
  
  socket.emit('message:send', {
    senderId: currentUser.id,
    receiverId: selectedUser.user_id || selectedUser.id,
    content
  });
  
  chatInput.value = '';
  chatInput.style.height = 'auto';
  
  // Stop typing
  socket.emit('typing:stop', {
    userId: currentUser.id,
    receiverId: selectedUser.user_id || selectedUser.id
  });
}

// ===== TYPING INDICATOR =====

chatInput.addEventListener('input', () => {
  if (!selectedUser) return;
  
  // Auto-resize
  chatInput.style.height = 'auto';
  chatInput.style.height = Math.min(chatInput.scrollHeight, 120) + 'px';
  
  // Typing indicator
  if (!isTyping) {
    isTyping = true;
    socket.emit('typing:start', {
      userId: currentUser.id,
      receiverId: selectedUser.user_id || selectedUser.id
    });
  }
  
  clearTimeout(typingTimeout);
  typingTimeout = setTimeout(() => {
    isTyping = false;
    socket.emit('typing:stop', {
      userId: currentUser.id,
      receiverId: selectedUser.user_id || selectedUser.id
    });
  }, 2000);
});

// ===== S