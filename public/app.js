document.addEventListener('DOMContentLoaded', () => {
    // --- DOM Elements ---
    const authView = document.getElementById('auth-view');
    const chatView = document.getElementById('chat-view');
    
    const loginForm = document.getElementById('login-form');
    const registerForm = document.getElementById('register-form');
    const tabLogin = document.getElementById('tab-login');
    const tabRegister = document.getElementById('tab-register');
    
    const authError = document.getElementById('auth-error');
    const authNotification = document.getElementById('auth-notification');
    
    const logoutBtn = document.getElementById('logout-btn');
    const userNameDisplay = document.getElementById('user-name');
    const userAvatarDisplay = document.getElementById('user-avatar');
    
    const chatForm = document.getElementById('chat-form');
    const msgInput = document.getElementById('msg-input');
    const messagesContainer = document.getElementById('messages-container');
    const roomListItems = document.querySelectorAll('.room-list .list-item');
    const onlineUsersList = document.getElementById('online-users');
    
    const currentRoomName = document.getElementById('current-room-name');
    const currentRoomDesc = document.getElementById('current-room-desc');
    const typingIndicator = document.getElementById('typing-indicator');
    const searchToggleBtn = document.getElementById('search-toggle-btn');
    const messageSearchInput = document.getElementById('message-search-input');
    const attachmentBtn = document.getElementById('attachment-btn');

    // --- API Configuration ---
    // Task 04 backend is usually on port 3003
    const API_BASE_URL = (window.location.port === '5500' || window.location.port === '5503') ? 'http://localhost:3003' : '';

    // --- State ---
    let token = localStorage.getItem('nexus_token');
    let currentUser = localStorage.getItem('nexus_user');
    let currentRoom = 'global';
    let socket = null;

    const roomDescriptions = {
        'global': 'Public channel for all Nexus users',
        'announcements': 'Important updates and news',
        'tech-support': 'Get help with technical issues'
    };

    // --- Initialization ---
    if (token && currentUser) {
        showChat();
    }

    // --- Auth View Logic ---
    tabLogin.addEventListener('click', () => {
        tabLogin.classList.add('active');
        tabRegister.classList.remove('active');
        loginForm.classList.remove('hidden');
        registerForm.classList.add('hidden');
        clearMessages();
    });

    tabRegister.addEventListener('click', () => {
        tabRegister.classList.add('active');
        tabLogin.classList.remove('active');
        registerForm.classList.remove('hidden');
        loginForm.classList.add('hidden');
        clearMessages();
    });

    function clearMessages() {
        authError.classList.add('hidden');
        authNotification.classList.add('hidden');
    }

    function showMessage(msg, isError = false) {
        const el = isError ? authError : authNotification;
        el.textContent = msg;
        el.classList.remove('hidden');
        if (!isError) setTimeout(() => el.classList.add('hidden'), 3000);
    }

    // Register
    registerForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const username = document.getElementById('reg-username').value;
        const email = document.getElementById('reg-email').value;
        const password = document.getElementById('reg-password').value;

        try {
            const res = await fetch(`${API_BASE_URL}/api/register`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username, email, password })
            });
            const data = await res.json();

            if (res.ok) {
                showMessage('Registration successful! Please sign in.');
                tabLogin.click();
            } else {
                showMessage(data.error || 'Registration failed', true);
            }
        } catch (err) {
            console.error('Registration error:', err);
            showMessage('Connection error. Is the backend server running on port 3003?', true);
        }
    });

    // Login
    loginForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const username = document.getElementById('login-username').value;
        const password = document.getElementById('login-password').value;

        try {
            const res = await fetch(`${API_BASE_URL}/api/login`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username, password })
            });
            const data = await res.json();

            if (res.ok) {
                token = data.token;
                currentUser = data.username;
                localStorage.setItem('nexus_token', token);
                localStorage.setItem('nexus_user', currentUser);
                showChat();
            } else {
                showMessage(data.error || 'Login failed', true);
            }
        } catch (err) {
            console.error('Login error:', err);
            showMessage('Connection error. Is the backend server running on port 3003?', true);
        }
    });

    // Logout
    logoutBtn.addEventListener('click', () => {
        localStorage.removeItem('nexus_token');
        localStorage.removeItem('nexus_user');
        if (socket) socket.disconnect();
        window.location.reload();
    });

    // --- Chat Logic ---

    function showChat() {
        authView.classList.remove('active');
        chatView.classList.add('active');
        
        userNameDisplay.textContent = currentUser;
        userAvatarDisplay.textContent = currentUser.charAt(0).toUpperCase();

        initSocket();
    }

    function initSocket() {
        socket = io(API_BASE_URL);

        socket.emit('join-room', { room: currentRoom, username: currentUser });

        socket.on('chat-history', (history) => {
            messagesContainer.innerHTML = '';
            history.forEach(msg => appendMessage(msg));
            scrollToBottom();
        });

        socket.on('new-message', (msg) => {
            appendMessage(msg);
            scrollToBottom();
        });

        socket.on('update-users', (users) => {
            renderOnlineUsers(users);
        });

        socket.on('user-joined', (data) => {
            appendSystemMessage(`${data.username} joined the chat`);
        });

        socket.on('user-typing', (data) => {
            typingIndicator.textContent = `${data.username} is typing...`;
            typingIndicator.classList.remove('hidden');
        });

        socket.on('user-stop-typing', () => {
            typingIndicator.classList.add('hidden');
        });
    }

    // Render a message in the UI
    function renderMessage(msg) {
        const isSelf = msg.username === currentUser;
        const msgDiv = document.createElement('div');
        msgDiv.className = `message ${isSelf ? 'self' : ''}`;
        
        const time = new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        
        let contentHtml = msg.content;
        if (msg.image_url) {
            contentHtml = `<img src="${msg.image_url}" class="chat-image" style="max-width:200px; border-radius:10px; display:block; margin-top:5px;">`;
        }

        msgDiv.innerHTML = `
            ${!isSelf ? `<div class="message-sender">${msg.username}</div>` : ''}
            <div class="message-bubble">
                <div class="message-text">${contentHtml}</div>
                <div class="message-time">${time}</div>
            </div>
        `;
        
        messagesContainer.appendChild(msgDiv);
        messagesContainer.scrollTop = messagesContainer.scrollHeight;
    }

    // --- Image Upload Logic ---
    const imageInput = document.getElementById('image-input');
    imageInput.addEventListener('change', async (e) => {
        const file = e.target.files[0];
        if (!file) return;

        const formData = new FormData();
        formData.append('image', file);

        const res = await fetch(`${API_BASE_URL}/api/upload`, {
            method: 'POST',
            body: formData
        });
        const data = await res.json();
        
        if (res.ok) {
            socket.emit('chatMessage', { 
                room: currentRoom, 
                username: currentUser, 
                content: 'Shared an image',
                image_url: data.url
            });
        }
        imageInput.value = ''; // Reset
    });

    function appendMessage(msg) {
        const isSent = msg.sender === currentUser;
        const messageEl = document.createElement('div');
        messageEl.className = `message ${isSent ? 'sent' : 'received'}`;
        
        const date = new Date(msg.timestamp);
        const timeStr = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

        messageEl.innerHTML = `
            ${!isSent ? `<div class="msg-sender">${msg.sender}</div>` : ''}
            <div class="msg-bubble">${msg.content}</div>
            <div class="msg-time">${timeStr}</div>
        `;
        messagesContainer.appendChild(messageEl);
    }

    function appendSystemMessage(text) {
        const systemMsg = document.createElement('div');
        systemMsg.style.textAlign = 'center';
        systemMsg.style.color = 'var(--text-muted)';
        systemMsg.style.fontSize = '12px';
        systemMsg.style.margin = '10px 0';
        systemMsg.textContent = text;
        messagesContainer.appendChild(systemMsg);
        scrollToBottom();
    }

    function renderOnlineUsers(users) {
        onlineUsersList.innerHTML = '';
        users.forEach(user => {
            const item = document.createElement('div');
            item.className = 'list-item';
            item.innerHTML = `
                <div class="status-dot online"></div>
                <span>${user}</span>
            `;
            onlineUsersList.appendChild(item);
        });
    }

    chatForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const content = msgInput.value.trim();
        if (content && socket) {
            socket.emit('send-message', {
                room: currentRoom,
                sender: currentUser,
                content: content
            });
            msgInput.value = '';
            socket.emit('stop-typing', { room: currentRoom, username: currentUser });
        }
    });

    // Typing Event logic
    let typingTimeout = null;
    msgInput.addEventListener('input', () => {
        if (!socket) return;
        
        socket.emit('typing', { room: currentRoom, username: currentUser });
        
        clearTimeout(typingTimeout);
        typingTimeout = setTimeout(() => {
            socket.emit('stop-typing', { room: currentRoom, username: currentUser });
        }, 2000);
    });

    // Room Switching
    roomListItems.forEach(item => {
        item.addEventListener('click', () => {
            const newRoom = item.getAttribute('data-room');
            if (newRoom === currentRoom) return;

            // Update UI
            roomListItems.forEach(i => i.classList.remove('active'));
            item.classList.add('active');
            
            currentRoom = newRoom;
            currentRoomName.textContent = item.querySelector('span').textContent;
            currentRoomDesc.textContent = roomDescriptions[newRoom];

            // Update Socket
            messagesContainer.innerHTML = '';
            socket.emit('join-room', { room: currentRoom, username: currentUser });
        });
    });

    // Search Logic
    searchToggleBtn.addEventListener('click', () => {
        messageSearchInput.classList.toggle('hidden');
        if (!messageSearchInput.classList.contains('hidden')) {
            messageSearchInput.focus();
        } else {
            messageSearchInput.value = '';
            filterMessages('');
        }
    });

    messageSearchInput.addEventListener('input', (e) => {
        filterMessages(e.target.value);
    });

    function filterMessages(query) {
        const messages = messagesContainer.querySelectorAll('.message');
        const lowerQuery = query.toLowerCase();
        
        messages.forEach(msg => {
            const text = msg.querySelector('.msg-bubble').textContent.toLowerCase();
            const sender = msg.querySelector('.msg-sender')?.textContent.toLowerCase() || '';
            if (text.includes(lowerQuery) || sender.includes(lowerQuery)) {
                msg.classList.remove('hidden');
            } else {
                msg.classList.add('hidden');
            }
        });
    }

    // Attachment Logic (Mock)
    attachmentBtn.addEventListener('click', () => {
        const link = prompt('Enter a link or file name to "attach":');
        if (link && socket) {
            socket.emit('send-message', {
                room: currentRoom,
                sender: currentUser,
                content: `Shared a link: ${link}`
            });
        }
    });

    function scrollToBottom() {
        messagesContainer.scrollTop = messagesContainer.scrollHeight;
    }
});
