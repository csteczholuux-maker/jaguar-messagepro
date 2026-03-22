const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const bcrypt = require('bcryptjs');
const { v4: uuidv4 } = require('uuid');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const db = require('./database'); // Load database PostgreSQL baru

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: "*", methods: ["GET", "POST"] }
});

// Ensure uploads directory exists
const uploadsDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

// Multer config for avatar uploads
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadsDir),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname);
    cb(null, `${uuidv4()}${ext}`);
  }
});
const upload = multer({ 
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowed = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
    cb(null, allowed.includes(file.mimetype));
  }
});

app.use(express.json());
app.use(express.static('public'));
app.use('/uploads', express.static(uploadsDir));

// Store connected users
const connectedUsers = new Map();

// Helper function untuk query database
const queryDB = async (text, params) => {
  const result = await db.query(text, params);
  return result;
};

// API Routes

// Register
app.post('/api/register', async (req, res) => {
  try {
    const { username, password, displayName } = req.body;
    
    if (!username || !password || !displayName) {
      return res.status(400).json({ error: 'Semua field harus diisi' });
    }
    
    if (username.length < 3) {
      return res.status(400).json({ error: 'Username minimal 3 karakter' });
    }
    
    if (password.length < 6) {
      return res.status(400).json({ error: 'Password minimal 6 karakter' });
    }
    
    // Cek user existing (PostgreSQL pakai $1, $2 dst)
    const existingUser = await queryDB('SELECT id FROM users WHERE username = $1', [username]);
    if (existingUser.rows.length > 0) {
      return res.status(400).json({ error: 'Username sudah digunakan' });
    }
    
    const hashedPassword = await bcrypt.hash(password, 10);
    const userId = uuidv4();
    
    await queryDB(`
      INSERT INTO users (id, username, password, display_name, avatar)
      VALUES ($1, $2, $3, $4, $5)
    `, [userId, username.toLowerCase(), hashedPassword, displayName, '/default-avatar.svg']);
    
    res.json({ success: true, message: 'Registrasi berhasil!', userId });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Terjadi kesalahan server' });
  }
});

// Login
app.post('/api/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    
    const result = await queryDB('SELECT * FROM users WHERE username = $1', [username.toLowerCase()]);
    const user = result.rows[0];
    
    if (!user) {
      return res.status(401).json({ error: 'Username atau password salah' });
    }
    
    const validPassword = await bcrypt.compare(password, user.password);
    if (!validPassword) {
      return res.status(401).json({ error: 'Username atau password salah' });
    }
    
    const { password: _, ...userData } = user;
    res.json({ success: true, message: 'Login berhasil!', user: userData });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Terjadi kesalahan server' });
  }
});

// Search users
app.get('/api/search', async (req, res) => {
  const { q, userId } = req.query;
  
  if (!q || !q.startsWith('@')) {
    return res.json({ users: [] });
  }
  
  const searchTerm = q.substring(1).toLowerCase() + '%';
  
  const result = await queryDB(`
    SELECT id, username, display_name, avatar, status 
    FROM users 
    WHERE username LIKE $1 AND id != $2
    LIMIT 10
  `, [searchTerm, userId]);
  
  res.json({ users: result.rows });
});

// Get conversations
app.get('/api/conversations/:userId', async (req, res) => {
  const { userId } = req.params;
  
  const result = await queryDB(`
    SELECT 
      c.id as conversation_id,
      c.last_message,
      c.last_message_time,
      u.id as user_id,
      u.username,
      u.display_name,
      u.avatar,
      u.status
    FROM conversations c
    JOIN users u ON (
      CASE 
        WHEN c.user1_id = $1 THEN c.user2_id = u.id
        ELSE c.user1_id = u.id
      END
    )
    ORDER BY c.last_message_time DESC
  `, [userId]);
  
  res.json({ conversations: result.rows });
});

// Get messages
app.get('/api/messages/:userId/:otherUserId', async (req, res) => {
  const { userId, otherUserId } = req.params;
  
  // Check if blocked
  const blockResult = await queryDB(`
    SELECT * FROM blocked_users 
    WHERE blocker_id = $1 AND blocked_id = $2
  `, [otherUserId, userId]);
  
  const isBlocked = blockResult.rows.length > 0;
  
  const messagesResult = await queryDB(`
    SELECT m.*, u.display_name as sender_name
    FROM messages m
    JOIN users u ON m.sender_id = u.id
    WHERE (sender_id = $1 AND receiver_id = $2) OR (sender_id = $2 AND receiver_id = $1)
    ORDER BY created_at ASC
  `, [userId, otherUserId]);
  
  // Mark as read
  await queryDB(`
    UPDATE messages 
    SET status = 'read' 
    WHERE sender_id = $1 AND receiver_id = $2 AND status != 'read'
  `, [otherUserId, userId]);
  
  res.json({ messages: messagesResult.rows, isBlocked });
});

// Update profile
app.put('/api/profile/:userId', upload.single('avatar'), async (req, res) => {
  const { userId } = req.params;
  const { displayName } = req.body;
  
  let updateQuery = 'UPDATE users SET display_name = $1';
  let params = [displayName];
  let paramIndex = 2;
  
  if (req.file) {
    updateQuery += `, avatar = $${paramIndex}`;
    params.push(`/uploads/${req.file.filename}`);
    paramIndex++;
  }
  
  updateQuery += ` WHERE id = $${paramIndex}`;
  params.push(userId);
  
  await queryDB(updateQuery, params);
  
  const result = await queryDB('SELECT id, username, display_name, avatar, status FROM users WHERE id = $1', [userId]);
  res.json({ success: true, user: result.rows[0] });
});

// Block user
app.post('/api/block', async (req, res) => {
  const { blockerId, blockedId } = req.body;
  
  await queryDB(`
    INSERT INTO blocked_users (blocker_id, blocked_id)
    VALUES ($1, $2)
    ON CONFLICT DO NOTHING
  `, [blockerId, blockedId]);
  
  res.json({ success: true, message: 'Pengguna berhasil diblokir' });
});

// Unblock user
app.delete('/api/block', async (req, res) => {
  const { blockerId, blockedId } = req.body;
  
  await queryDB(`
    DELETE FROM blocked_users 
    WHERE blocker_id = $1 AND blocked_id = $2
  `, [blockerId, blockedId]);
  
  res.json({ success: true, message: 'Pengguna berhasil di-unblock' });
});

// Check block status
app.get('/api/block-status/:userId/:otherUserId', async (req, res) => {
  const { userId, otherUserId } = req.params;
  
  const blockedByMe = await queryDB(`
    SELECT * FROM blocked_users WHERE blocker_id = $1 AND blocked_id = $2
  `, [userId, otherUserId]);
  
  const blockedByThem = await queryDB(`
    SELECT * FROM blocked_users WHERE blocker_id = $1 AND blocked_id = $2
  `, [otherUserId, userId]);
  
  res.json({ 
    blockedByMe: blockedByMe.rows.length > 0,
    blockedByThem: blockedByThem.rows.length > 0
  });
});

// Clear chat
app.delete('/api/chat/:userId/:otherUserId', async (req, res) => {
  const { userId, otherUserId } = req.params;
  
  await queryDB(`
    DELETE FROM messages 
    WHERE (sender_id = $1 AND receiver_id = $2) OR (sender_id = $2 AND receiver_id = $1)
  `, [userId, otherUserId]);
  
  res.json({ success: true, message: 'Chat berhasil dihapus' });
});

// Get user by ID
app.get('/api/user/:userId', async (req, res) => {
  const result = await queryDB('SELECT id, username, display_name, avatar, status FROM users WHERE id = $1', [req.params.userId]);
  if (result.rows.length === 0) {
    return res.status(404).json({ error: 'User tidak ditemukan' });
  }
  res.json({ user: result.rows[0] });
});

// Socket.io handlers
io.on('connection', (socket) => {
  console.log('User connected:', socket.id);
  
  socket.on('user:connect', async (userId) => {
    connectedUsers.set(userId, socket.id);
    await queryDB('UPDATE users SET status = $1 WHERE id = $2', ['online', userId]);
    io.emit('user:status', { userId, status: 'online' });
  });
  
  socket.on('user:disconnect', async (userId) => {
    connectedUsers.delete(userId);
    await queryDB('UPDATE users SET status = $1 WHERE id = $2', ['offline', userId]);
    io.emit('user:status', { userId, status: 'offline' });
  });
  
  socket.on('message:send', async (data) => {
    const { senderId, receiverId, content } = data;
    
    // Check if blocked
    const blockResult = await queryDB(`
      SELECT * FROM blocked_users 
      WHERE (blocker_id = $1 AND blocked_id = $2) OR (blocker_id = $2 AND blocked_id = $1)
    `, [receiverId, senderId]);
    
    if (blockResult.rows.length > 0) {
      socket.emit('message:error', { error: 'Tidak dapat mengirim pesan' });
      return;
    }
    
    const messageId = uuidv4();
    
    // Create or update conversation
    let conversation = await queryDB(`
      SELECT id FROM conversations 
      WHERE (user1_id = $1 AND user2_id = $2) OR (user1_id = $2 AND user2_id = $1)
    `, [senderId, receiverId]);
    
    if (conversation.rows.length === 0) {
      const convId = uuidv4();
      await queryDB(`
        INSERT INTO conversations (id, user1_id, user2_id, last_message, last_message_time)
        VALUES ($1, $2, $3, $4, NOW())
      `, [convId, senderId, receiverId, content]);
    } else {
      await queryDB(`
        UPDATE conversations 
        SET last_message = $1, last_message_time = NOW()
        WHERE id = $2
      `, [content, conversation.rows[0].id]);
    }
    
    // Insert message
    await queryDB(`
      INSERT INTO messages (id, sender_id, receiver_id, content, status)
      VALUES ($1, $2, $3, $4, 'sent')
    `, [messageId, senderId, receiverId, content]);
    
    const messageResult = await queryDB(`
      SELECT m.*, u.display_name as sender_name, u.avatar
      FROM messages m
      JOIN users u ON m.sender_id = u.id
      WHERE m.id = $1
    `, [messageId]);
    
    const message = messageResult.rows[0];
    
    // Send to receiver if online
    const receiverSocket = connectedUsers.get(receiverId);
    if (receiverSocket) {
      io.to(receiverSocket).emit('message:receive', message);
    }
    
    // Confirm to sender
    socket.emit('message:sent', message);
  });
  
  socket.on('message:read', async (data) => {
    const { senderId, receiverId } = data;
    
    await queryDB(`
      UPDATE messages 
      SET status = 'read' 
      WHERE sender_id = $1 AND receiver_id = $2 AND status != 'read'
    `, [senderId, receiverId]);
    
    const senderSocket = connectedUsers.get(senderId);
    if (senderSocket) {
      io.to(senderSocket).emit('message:readReceipt', { receiverId });
    }
  });
  
  socket.on('typing:start', (data) => {
    const { userId, receiverId } = data;
    const receiverSocket = connectedUsers.get(receiverId);
    if (receiverSocket) {
      io.to(receiverSocket).emit('typing:status', { userId, isTyping: true });
    }
  });
  
  socket.on('typing:stop', (data) => {
    const { userId, receiverId } = data;
    const receiverSocket = connectedUsers.get(receiverId);
    if (receiverSocket) {
      io.to(receiverSocket).emit('typing:status', { userId, isTyping: false });
    }
  });
  
  socket.on('user:blocked', (data) => {
    const { blockedId } = data;
    const blockedSocket = connectedUsers.get(blockedId);
    if (blockedSocket) {
      io.to(blockedSocket).emit('you:are:blocked', data);
    }
  });
  
  socket.on('disconnect', () => {
    console.log('User disconnected:', socket.id);
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Jaguar Message server running on port ${PORT}`);
});