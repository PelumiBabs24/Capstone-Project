import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { createDatabase } from '../src/db/connection.js';
import { SqliteRepository } from '../src/repositories/sqlite.js';
import { createAuthService } from '../src/services/authService.js';

function promptHidden(prompt) {
  if (!stdin.isTTY || !stdout.isTTY || typeof stdin.setRawMode !== 'function') {
    throw new Error('Organizer setup must run in an interactive terminal.');
  }

  return new Promise((resolve, reject) => {
    const wasRaw = stdin.isRaw;
    let value = '';
    let settled = false;

    function finish(error) {
      if (settled) return;
      settled = true;
      stdin.off('data', onData);
      stdin.off('end', onEnd);
      stdin.setRawMode(wasRaw);
      stdin.pause();
      stdout.write('\n');
      if (error) reject(error);
      else resolve(value);
      value = '';
    }

    function onEnd() {
      finish(new Error('Password input ended before it was complete.'));
    }

    function onData(chunk) {
      for (const character of String(chunk)) {
        if (character === '\u0003') {
          finish(new Error('Organizer setup cancelled.'));
          return;
        }
        if (character === '\r' || character === '\n') {
          finish();
          return;
        }
        if (character === '\u007f' || character === '\b') {
          value = value.slice(0, -1);
        } else if (character >= ' ') {
          value += character;
        }
      }
    }

    stdout.write(prompt);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.on('data', onData);
    stdin.once('end', onEnd);
  });
}

async function main() {
  if (process.argv.length > 2) {
    throw new Error('This command does not accept command-line arguments.');
  }
  const terminal = createInterface({ input: stdin, output: stdout });
  let email;
  try {
    email = (await terminal.question('First organizer email: ')).trim();
  } finally {
    terminal.close();
  }

  const password = await promptHidden('Password (at least 8 characters): ');
  const database = createDatabase();
  try {
    const authService = createAuthService(new SqliteRepository(database));
    const organizer = await authService.provisionFirstOrganizer({ email, password });
    stdout.write(`Created the first organizer account for ${organizer.email} (${organizer.id}).\n`);
  } finally {
    database.close();
  }
}

main().catch((error) => {
  stdout.write(`Organizer setup failed: ${error.message}\n`);
  process.exitCode = 1;
});
