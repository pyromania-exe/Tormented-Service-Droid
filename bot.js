import 'dotenv/config';
import fs from 'node:fs';
import express from 'express';
import {
  Client, GatewayIntentBits, EmbedBuilder,
  PermissionFlagsBits, MessageFlags
} from 'discord.js';

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.GuildMessageReactions,
    GatewayIntentBits.MessageContent
  ],
  partials: ['MESSAGE', 'CHANNEL', 'REACTION', 'USER', 'GUILD_MEMBER']
});

// Simple JSON storage for defaults (swap with a DB later if you want)
const storeFile = './store.json';
let store = fs.existsSync(storeFile) ? JSON.parse(fs.readFileSync(storeFile)) : { defaultChannelId: null };
const saveStore = () => fs.writeFileSync(storeFile, JSON.stringify(store, null, 2));
// In-memory pending verifications (not persisted)
let pending = {}; // { discordUserId: { robloxUserId, robloxUsername, code } }

client.once('clientReady', () => {
  console.log(`Logged in as ${client.user.tag}`);
});

// Helper: build branded embed
function syndicateEmbed(title, message, imageUrl) {
  const embed = new EmbedBuilder()
    .setTitle(title)
    .setDescription(message)
    .setColor(0x7A0A0A)
    .setTimestamp(new Date());

  if (imageUrl) embed.setImage(imageUrl);
  return embed;
}

// --- Roblox verification helpers ---
// Generate a short code for verification
function makeCode() {
  return Math.random().toString(36).slice(2, 8).toUpperCase();
}

// Lookup Roblox user by username
async function robloxUserByName(username) {
  const res = await fetch(`https://users.roblox.com/v1/users/search?keyword=${encodeURIComponent(username)}&limit=10`);
  const data = await res.json();
  const match = data.data?.find(u => u.name.toLowerCase() === username.toLowerCase());
  return match || null; // { id, name, displayName }
}

// Optional: check user's description for the code (simple verification method)
async function robloxUserDescription(robloxUserId) {
  const res = await fetch(`https://users.roblox.com/v1/users/${robloxUserId}`);
  const data = await res.json();
  return data.description || '';
}

// Get group roles for a user
async function robloxUserGroupRoles(robloxUserId) {
  console.log('Fetching roles for Roblox user ID:', robloxUserId);
  const res = await fetch(`https://groups.roblox.com/v1/users/${robloxUserId}/groups/roles`);
  const data = await res.json();
  // The API returns an object with a `data` array: { data: [ ... ] }
  return Array.isArray(data.data) ? data.data : [];
}

// Find member's role mapping for your group
function getDiscordRoleForRobloxRank(groupRoles, groupId, rankToRole) {
  const entry = groupRoles.find(g => g.group?.id === Number(groupId));
  if (!entry) return null;
  const rankId = entry.role?.rank; // number (e.g., 1, 50, 100)
  const discordRoleId = rankToRole[String(rankId)];
  return { rankId, discordRoleId };
}

// Resolve rank->role with detailed result (used by /sync)
function resolveRankRole(groupRoles, groupId, rankToRole) {
  const entry = groupRoles.find(g => g.group?.id === Number(groupId));
  if (!entry) return { ok: false, reason: 'NOT_IN_GROUP' };
  const rankId = entry.role?.rank;
  const discordRoleId = rankToRole[String(rankId)];
  if (!discordRoleId) return { ok: false, reason: 'NO_MAPPING', rankId };
  return { ok: true, rankId, discordRoleId };
}

// Get target channel (option or stored default)
function resolveChannel(interaction, optionName = 'channel') {
  const selected = interaction.options.getChannel(optionName);
  if (selected) return selected;
  if (store.defaultChannelId) return interaction.guild.channels.cache.get(store.defaultChannelId) ?? null;
  return null;
}

// Restrict commands to leadership (manage server or a role check)
function isLeader(interaction) {
  const member = interaction.member;
  return (
    member.permissions.has(PermissionFlagsBits.ManageGuild) ||
    member.roles.cache.some(r => ['Syndicate Leader', 'Herald'].includes(r.name))
  );
}

client.on('interactionCreate', async interaction => {
  if (!interaction.isChatInputCommand()) return;
  // Leadership-only commands
  const leaderOnly = ['announce', 'send', 'setchannel', 'reactionrole', 'setrankrole'];
    if (leaderOnly.includes(interaction.commandName) && !isLeader(interaction)) {
    return interaction.reply({ content: 'You need leadership permissions to use this command.', flags: MessageFlags.Ephemeral });
  }

// announce
if (interaction.commandName === 'announce') {
  const msg = interaction.options.getString('message', true);
  const title = interaction.options.getString('title') || 'Faction Announcement';
  const image = interaction.options.getString('image');
  const ping = interaction.options.getBoolean('ping') || false;
  const channel = resolveChannel(interaction);
  if (!channel) return interaction.reply({ content: 'No channel set. Use /setchannel or specify a channel option.', flags: MessageFlags.Ephemeral });

  const embed = syndicateEmbed(title, msg, image);
  await channel.send({ content: ping ? '@everyone 📢' : '📢', embeds: [embed] });
  await interaction.reply({ content: `Announcement posted in #${channel.name}.`, flags: MessageFlags.Ephemeral });
}

  // reactionrole
  if (interaction.commandName === 'reactionrole') {
    const messageId = interaction.options.getString('message', true);
    const emoji = interaction.options.getString('emoji', true);
    const role = interaction.options.getRole('role', true);

    if (!store.reactionRoles) store.reactionRoles = {};
    if (!store.reactionRoles[messageId]) store.reactionRoles[messageId] = {};
    store.reactionRoles[messageId][emoji] = role.id;
    saveStore();

    const channel = interaction.channel;
    const targetMessage = await channel.messages.fetch(messageId);
    await targetMessage.react(emoji);

  await interaction.reply({ content: `Reaction role set: ${emoji} → ${role.name}`, flags: MessageFlags.Ephemeral });
  }

  // setrankrole
  if (interaction.commandName === 'setrankrole') {
    if (!isLeader(interaction)) {
      return interaction.reply({ content: 'You need leadership permissions to set rank mappings.', flags: MessageFlags.Ephemeral });
    }
    const rank = interaction.options.getInteger('rank', true);
    const role = interaction.options.getRole('role', true);
    store.rankToRole = store.rankToRole || {};
    store.rankToRole[String(rank)] = role.id;
    saveStore();
  await interaction.reply({ content: `Mapped Roblox rank ${rank} → <@&${role.id}>.`, flags: MessageFlags.Ephemeral });
  }

  // setchannel
  if (interaction.commandName === 'setchannel') {
    if (!isLeader(interaction)) {
      return interaction.reply({ content: 'npm start.', flags: MessageFlags.Ephemeral });
    }
    const ch = interaction.options.getChannel('channel', true);
  if (!ch.isTextBased()) return interaction.reply({ content: 'Please select a text channel.', flags: MessageFlags.Ephemeral });

    store.defaultChannelId = ch.id;
    saveStore();
  await interaction.reply({ content: `Default channel set to #${ch.name}.`, flags: MessageFlags.Ephemeral });
  }

// send
if (interaction.commandName === 'send') {
  const msg = interaction.options.getString('message', true);
  const title = interaction.options.getString('title') || 'The droid has something to say!';
  const image = interaction.options.getString('image');
  const ping = interaction.options.getBoolean('ping') || false;
  const channel = resolveChannel(interaction);
  if (!channel) return interaction.reply({ content: 'No channel set. Use /setchannel or specify a channel option.', flags: MessageFlags.Ephemeral });

  const embed = syndicateEmbed(title, msg, image);
  await channel.send({ content: ping ? '@everyone' : null, embeds: [embed] });
  await interaction.reply({ content: `Message sent to #${channel.name}.`, flags: MessageFlags.Ephemeral });
}
  // /verify
  if (interaction.commandName === 'verify') {
    const username = interaction.options.getString('username', true);
    const user = await robloxUserByName(username);
    if (!user) {
      return interaction.reply({ content: `Couldn’t find Roblox user "${username}".`, flags: MessageFlags.Ephemeral });
    }
    const code = makeCode();
    pending[interaction.user.id] = { robloxUserId: user.id, robloxUsername: user.name, code };
    await interaction.reply({
      content: `Verification step:\n1) Add this code to your Roblox profile description:\n\n${code}\n\n2) Then run /confirm code:${code}`,
      flags: MessageFlags.Ephemeral
    });
  }

  // /confirm
  if (interaction.commandName === 'confirm') {
    const code = interaction.options.getString('code', true);
    const record = pending[interaction.user.id];
    if (!record || record.code !== code) {
      return interaction.reply({ content: 'No pending verification with that code.', flags: MessageFlags.Ephemeral });
    }
    const description = await robloxUserDescription(record.robloxUserId);
    if (!description || !description.includes(code)) {
      return interaction.reply({ content: 'Code not found in your Roblox profile description. Update it and try again.', flags: MessageFlags.Ephemeral });
    }
    // Save verification
    store.verifications = store.verifications || {};
    store.verifications[interaction.user.id] = {
      robloxUserId: record.robloxUserId,
      robloxUsername: record.robloxUsername,
      verifiedAt: new Date().toISOString()
    };
    saveStore();
    delete pending[interaction.user.id];
  await interaction.reply({ content: `Verified as ${record.robloxUsername}. You can now run /sync.`, flags: MessageFlags.Ephemeral });
  }

  // /sync
  if (interaction.commandName === 'sync') {
    const link = store.verifications?.[interaction.user.id];
    if (!link) {
      return interaction.reply({ content: 'You are not verified. Run /verify first.', flags: MessageFlags.Ephemeral });
    }

  const roles = await robloxUserGroupRoles(link.robloxUserId);
  console.log(JSON.stringify(roles, null, 2));
  const result = getDiscordRoleForRobloxRank(roles, process.env.ROBLOX_GROUP_ID, store.rankToRole || {});
    if (!result) {
      return interaction.reply({
        content: 'Could not resolve your Roblox rank. Are you in the group and is it mapped?',
        flags: MessageFlags.Ephemeral
      });
    }

    const { rankId, discordRoleId } = result;
    if (!discordRoleId) {
      return interaction.reply({ content: `No Discord role mapped for Roblox rank ${rankId}.`, flags: MessageFlags.Ephemeral });
    }

    const member = await interaction.guild.members.fetch(interaction.user.id);
    // Remove any mapped roles the user shouldn’t have
    const mappedRoleIds = Object.values(store.rankToRole || {});
    const toRemove = member.roles.cache.filter(r => mappedRoleIds.includes(r.id) && r.id !== discordRoleId).map(r => r.id);
    if (toRemove.length) await member.roles.remove(toRemove).catch(() => {});
    // Add the correct role
    await member.roles.add(discordRoleId).catch(() => {});

    await interaction.reply({ content: `Synced. Roblox rank ${rankId} → Discord role <@&${discordRoleId}>.`, flags: MessageFlags.Ephemeral });
  }
});

// Express API for website-triggered posts
const app = express();
app.use(express.json());

// Auth middleware
function verifySecret(req, res, next) {
  const header = req.headers['x-web-secret'];
  if (!header || header !== process.env.WEB_SECRET) {
    return res.status(403).json({ error: 'Forbidden' });
  }
  next();
}

/**
 * POST /api/announce
 * body: { message: string, channelId?: string, title?: string }
 * header: x-web-secret: WEB_SECRET
 */
app.post('/api/announce', verifySecret, async (req, res) => {
  try {
  const { message, channelId, title, image } = req.body;
    if (!message) return res.status(400).json({ error: 'message required' });

    const guild = client.guilds.cache.get(process.env.GUILD_ID);
    if (!guild) return res.status(400).json({ error: 'bot not in guild' });

    const channel = channelId
      ? guild.channels.cache.get(channelId)
      : (store.defaultChannelId ? guild.channels.cache.get(store.defaultChannelId) : null);

    if (!channel) return res.status(400).json({ error: 'no target channel' });

  const embed = syndicateEmbed(title || 'Faction Announcement', message, image);
    const sent = await channel.send({ content: '📢', embeds: [embed] });

    return res.json({ ok: true, messageId: sent.id });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: 'server error' });
  }
});

/**
 * POST /api/send
 * body: { message: string, channelId?: string, title?: string }
 */
app.post('/api/send', verifySecret, async (req, res) => {
  try {
  const { message, channelId, title, image } = req.body;
    if (!message) return res.status(400).json({ error: 'message required' });

    const guild = client.guilds.cache.get(process.env.GUILD_ID);
    const channel = channelId
      ? guild.channels.cache.get(channelId)
      : (store.defaultChannelId ? guild.channels.cache.get(store.defaultChannelId) : null);

    if (!channel) return res.status(400).json({ error: 'no target channel' });

  const embed = syndicateEmbed(title || 'The droid has something to say!', message, image);
    const sent = await channel.send({ embeds: [embed] });
    return res.json({ ok: true, messageId: sent.id });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: 'server error' });
  }
});

app.listen(process.env.PORT, () => {
  console.log(`Web API listening on port ${process.env.PORT}`);
});

// Reaction role handlers
client.on('messageReactionAdd', async (reaction, user) => {
  if (user.bot) return;
  const { message, emoji } = reaction;
  const mapping = store.reactionRoles?.[message.id];
  if (!mapping) return;

  const roleId = mapping[emoji.name];
  if (!roleId) return;

  const member = await message.guild.members.fetch(user.id);
  await member.roles.add(roleId);
});

client.on('messageReactionRemove', async (reaction, user) => {
  if (user.bot) return;
  const { message, emoji } = reaction;
  const mapping = store.reactionRoles?.[message.id];
  if (!mapping) return;

  const roleId = mapping[emoji.name];
  if (!roleId) return;

  const member = await message.guild.members.fetch(user.id);
  await member.roles.remove(roleId);
});

client.login(process.env.DISCORD_TOKEN);
