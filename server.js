// Debugging: Catch and log errors that might be crashing the server
process.on('uncaughtException', (err) => {
    console.error('UNCAUGHT EXCEPTION:', err);
});
process.on('unhandledRejection', (reason, promise) => {
    console.error('UNHANDLED REJECTION:', reason);
});

const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const sqlite3 = require('sqlite3').verbose();
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const path = require('path');
const multer = require('multer');
const fs = require('fs');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
    cors: {
        origin: "*",
        methods: ["GET", "POST"]
    }
});

const PORT = process.env.PORT || 3003;
const SECRET_KEY = 'prodigy_chat_secure_8811';

// Initializing uploads directory for attachments
if (!fs.existsSync('./uploads')) {
    fs.mkdirSync('./uploads');
}

// Global Middleware configuration
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// Manual CORS Middleware
app.use((req, res, next) => {
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept, Authorization');
    if (req.method === 'OPTIONS') {
        res.header('Access-Control-Allow-Methods', 'PUT, POST, PATCH, DELETE, GET');
        return res.status(200).json({});
    }
    next();
});

// Storage
const storage = multer.diskStorage({
    destination: './uploads/',
    filename: (req, file, cb) => {
        cb(null, 'chat-' + Date.now() + path.extname(file.originalname));
    }
});
const upload = multer({ storage });

app.post('/api/upload', upload.single('image'), (req, res) => {
    if (!req.file) return res.status(400).send('No file uploaded.');
    res.json({ url: `/uploads/${req.file.filename}` });
});

// Database Setup
const db = new sqlite3.Database(path.join(__dirname, 'chat.sqlite'), (err) => {
    if (err) {
        console.error('Database opening error:', err);
    } else {
        console.log('Connected to the SQLite database.');
        initializeDatabase();
    }
});

function initializeDatabase() {
    db.serialize(() => {
        // Users table
        db.run(`CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT UNIQUE,
            email TEXT,
            password TEXT
        )`);

        // Messages table
        db.run(`CREATE TABLE IF NOT EXISTS messages (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            room TEXT,
            sender TEXT,
            content TEXT,
            timestamp DATETIME DEFAULT CURRENT_TIMESTAMP
        )`);
    });
}

// --- Authentication Routes ---

app.post('/api/register', async (req, res) => {
    const { username, email, password } = req.body;
    if (!username || !password) return res.status(400).json({ error: 'Missing fields' });

    try {
        const hashedPassword = await bcrypt.hash(password, 10);
        db.run("INSERT INTO users (username, email, password) VALUES (?, ?, ?)", [username, email, hashedPassword], function(err) {
            if (err) {
                if (err.message.includes('UNIQUE')) return res.status(400).json({ error: 'Username already exists' });
                return res.status(500).json({ error: err.message });
            }
            res.json({ message: 'User registered successfully' });
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/login', (req, res) => {
    const { username, password } = req.body;
    console.log(`[CHAT] Login attempt for: ${username}`);
    db.get("SELECT * FROM users WHERE username = ?", [username], async (err, user) => {
        if (err) {
            console.error('[CHAT] Database error during login:', err);
            return res.status(500).json({ error: err.message });
        }
        if (!user) {
            console.warn(`[CHAT] Login failed: User ${username} not found`);
            return res.status(400).json({ error: 'User not found' });
        }

        const match = await bcrypt.compare(password, user.password);
        if (!match) {
            console.warn(`[CHAT] Login failed: Invalid password for ${username}`);
            return res.status(400).json({ error: 'Invalid password' });
        }

        console.log(`[CHAT] Login successful: ${username}`);
        const token = jwt.sign({ id: user.id, username: user.username }, SECRET_KEY, { expiresIn: '24h' });
        res.json({ token, username: user.username });
    });
});

// Auth Middleware
function authenticateToken(req, res, next) {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];
    if (!token) return res.sendStatus(401);

    jwt.verify(token, SECRET_KEY, (err, user) => {
        if (err) return res.sendStatus(403);
        req.user = user;
        next();
    });
}

app.get('/api/me', authenticateToken, (req, res) => {
    res.json({ user: req.user });
});

// --- Socket.io Logic ---

const onlineUsers = new Map(); // socket.id -> username

io.on('connection', (socket) => {
    console.log('A user connected:', socket.id);

    socket.on('join-room', ({ room, username }) => {
        // Leave previous rooms
        socket.rooms.forEach(r => {
            if (r !== socket.id) socket.leave(r);
        });

        socket.join(room);
        onlineUsers.set(socket.id, username);
        
        console.log(`${username} joined room: ${room}`);

        // Load chat history from SQLite
        db.all("SELECT sender, content, timestamp FROM messages WHERE room = ? ORDER BY timestamp DESC LIMIT 50", [room], (err, rows) => {
            if (!err) {
                socket.emit('chat-history', rows.reverse());
            }
        });

        // Notify others
        socket.to(room).emit('user-joined', { username, room });
        
        // Update online users list for everyone
        io.emit('update-users', Array.from(new Set(onlineUsers.values())));
    });

    socket.on('send-message', ({ room, sender, content }) => {
        const timestamp = new Date().toISOString();
        
        // Save to Database
        db.run("INSERT INTO messages (room, sender, content, timestamp) VALUES (?, ?, ?, ?)", [room, sender, content, timestamp]);

        // Broadcast to everyone in the room
        io.to(room).emit('new-message', { sender, content, timestamp });
    });

    socket.on('typing', ({ room, username }) => {
        socket.to(room).emit('user-typing', { username });
    });

    socket.on('stop-typing', ({ room, username }) => {
        socket.to(room).emit('user-stop-typing', { username });
    });

    socket.on('disconnect', () => {
        const username = onlineUsers.get(socket.id);
        if (username) {
            console.log(`${username} disconnected`);
            onlineUsers.delete(socket.id);
            io.emit('update-users', Array.from(new Set(onlineUsers.values())));
        }
    });
});

// Start Server
server.listen(PORT, () => {
    console.log(`Prodigy Chat backend live on port ${PORT}`);
});
