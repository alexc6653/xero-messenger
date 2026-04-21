const { 
    Client, GatewayIntentBits, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, 
    ChannelType, Events, Partials, REST, Routes, SlashCommandBuilder 
} = require('discord.js');
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const multer = require('multer'); // Für Datei-Uploads

// --- KONFIGURATION ---
const token = 'MTQ2NjQ1MjQzNzA5NDM3MTUwMQ.GstZgd.YG43NdCI7bhFn1SLVDba97YvYzFZWfGDi3WudA';
const clientId = '1466452437094371501';
const port = 3000;

const client = new Client({ 
    intents: [
        GatewayIntentBits.Guilds, 
        GatewayIntentBits.GuildMessages, 
        GatewayIntentBits.MessageContent,
        GatewayIntentBits.DirectMessages,
        GatewayIntentBits.GuildMembers
    ],
    partials: [Partials.Channel, Partials.Message, Partials.User] 
});

const app = express();
const server = http.createServer(app);
const io = new Server(server);

// Multer Setup (Dateien im Arbeitsspeicher zwischenspeichern)
const upload = multer({ storage: multer.memoryStorage() });

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// --- WEB API ---

app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

// Liste der Server/Kanäle laden
app.get('/api/list', (req, res) => {
    const data = { guilds: [] };
    client.guilds.cache.forEach(guild => {
        const channels = guild.channels.cache
            .filter(c => c.type === ChannelType.GuildText)
            .map(c => ({ id: c.id, name: c.name }));
        data.guilds.push({ name: guild.name, channels });
    });
    res.json(data);
});

// Verlauf laden (Inklusive Bilder/Dateien)
app.get('/api/history/:id', async (req, res) => {
    try {
        const isDM = req.query.isDM === 'true';
        let channel;
        if (isDM) {
            const user = await client.users.fetch(req.params.id);
            channel = user.dmChannel || await user.createDM();
        } else {
            channel = await client.channels.fetch(req.params.id);
        }
        const messages = await channel.messages.fetch({ limit: 50 });
        res.json(messages.reverse().map(m => ({
            id: m.id,
            author: m.author.username,
            authorId: m.author.id,
            content: m.content,
            timestamp: m.createdAt.toLocaleTimeString(),
            attachments: m.attachments.map(a => ({ url: a.url, name: a.name }))
        })));
    } catch (e) { res.status(500).json([]); }
});

// Rollen & Mitglieder für @Pings
app.get('/api/mentions/:channelId', async (req, res) => {
    try {
        const channel = await client.channels.fetch(req.params.channelId);
        if (!channel.guild) return res.json({ members: [], roles: [] });
        const members = await channel.guild.members.fetch();
        const roles = channel.guild.roles.cache;
        res.json({
            members: members.map(m => ({ id: m.id, name: m.user.username })),
            roles: roles.map(r => ({ id: r.id, name: r.name }))
        });
    } catch (e) { res.json({ members: [], roles: [] }); }
});

// NACHRICHT SENDEN (Mit Datei-Unterstützung)
app.post('/api/send', upload.single('file'), async (req, res) => {
    try {
        const { targetId, message, isDM } = req.body;
        const target = isDM === 'true' ? await client.users.fetch(targetId) : await client.channels.fetch(targetId);
        
        const payload = { content: message || "" };
        
        // Falls eine Datei hochgeladen wurde
        if (req.file) {
            payload.files = [{
                attachment: req.file.buffer,
                name: req.file.originalname
            }];
        }

        await target.send(payload);
        res.json({ success: true });
    } catch (e) { 
        console.error(e);
        res.status(500).json({ error: e.message }); 
    }
});

// Nachricht bearbeiten
app.post('/api/edit', async (req, res) => {
    try {
        const { channelId, messageId, content, isDM } = req.body;
        const chan = isDM ? (await client.users.fetch(channelId)).dmChannel : await client.channels.fetch(channelId);
        const msg = await chan.messages.fetch(messageId);
        await msg.edit(content);
        res.json({ success: true });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

// Nachricht löschen
app.post('/api/delete', async (req, res) => {
    try {
        const { channelId, messageId, isDM } = req.body;
        const chan = isDM ? (await client.users.fetch(channelId)).dmChannel : await client.channels.fetch(channelId);
        const msg = await chan.messages.fetch(messageId);
        await msg.delete();
        res.json({ success: true });
    } catch (e) { res.status(500).json({ error: e.message }); }
});

// Live Updates via Socket.io
client.on(Events.MessageCreate, message => {
    if (message.author.bot && message.author.id !== client.user.id) return;
    
    // ID Bestimmung für Privat-Chats
    let chatPartnerId = message.channel.id;
    if (message.channel.type === ChannelType.DM) {
        chatPartnerId = (message.author.id === client.user.id) ? message.channel.recipientId : message.author.id;
    }

    io.emit('new_message', {
        id: message.id,
        author: message.author.username,
        authorId: message.author.id,
        content: message.content,
        channelId: chatPartnerId,
        isDM: message.channel.type === ChannelType.DM,
        timestamp: new Date().toLocaleTimeString(),
        attachments: message.attachments.map(a => ({ url: a.url, name: a.name }))
    });
});

// --- SERVER START ---
client.once(Events.ClientReady, () => {
    console.log(`✅ Bot online: ${client.user.tag}`);
    server.listen(port, () => console.log(`🚀 Dashboard auf http://localhost:${port}`));
});

client.login(token);