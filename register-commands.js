import 'dotenv/config';
import { REST, Routes } from 'discord.js';

const commands = [
  {
    name: 'announce',
    description: 'Post a faction announcement',
    options: [
      { name: 'message', description: 'Announcement text', type: 3, required: true },
      { name: 'title', description: 'Embed title', type: 3, required: false },
      { name: 'image', description: 'Embed image URL', type: 3, required: false },
      { name: 'channel', description: 'Target channel', type: 7, required: false },
      { name: 'ping', description: 'Ping @everyone?', type: 5, required: false }
    ]
  },
  {
    name: 'reactionrole',
    description: 'Bind a reaction emoji to a role',
    options: [
      { name: 'message', description: 'Target message ID', type: 3, required: true },
      { name: 'emoji', description: 'Emoji to react with', type: 3, required: true },
      { name: 'role', description: 'Role to assign', type: 8, required: true }
    ]
  },
  {
    name: 'setchannel',
    description: 'Set default announcement channel',
    options: [
      { name: 'channel', description: 'Channel to use by default', type: 7, required: true }
    ]
  },
  {
    name: 'send',
    description: 'Send a message from the bot’s POV',
    options: [
      { name: 'message', description: 'Text to send', type: 3, required: true },
      { name: 'title', description: 'Embed title', type: 3, required: false },
      { name: 'image', description: 'Embed image URL', type: 3, required: false },
      { name: 'channel', description: 'Target channel', type: 7, required: false }
    ]
  }
  ,
  {
    name: 'verify',
    description: 'Link your Roblox account',
    options: [
      { name: 'username', description: 'Your Roblox username', type: 3, required: true }
    ]
  },
  {
    name: 'confirm',
    description: 'Confirm verification after updating your Roblox profile',
    options: [
      { name: 'code', description: 'Verification code you were given', type: 3, required: true }
    ]
  },
  {
    name: 'sync',
    description: 'Sync your Discord roles from your Roblox group rank',
    options: []
  }

  ,
  {
    name: 'setrankrole',
    description: 'Map a Roblox rank to a Discord role',
    options: [
      { name: 'rank', description: 'Roblox rank ID (number)', type: 4, required: true },
      { name: 'role', description: 'Discord role', type: 8, required: true }
    ]
  }
];

const rest = new REST({ version: '10' }).setToken(process.env.DISCORD_TOKEN);

async function main() {
  await rest.put(
    Routes.applicationGuildCommands(process.env.APP_ID, process.env.GUILD_ID),
    { body: commands }
  );
  console.log('Slash commands registered.');
}
main().catch(console.error);
