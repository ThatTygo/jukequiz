// Tests nooit tegen de echte spelstand, instellingen of quizzes laten draaien (npm test laadt dit als eerste).
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';

const dir = mkdtempSync(`${tmpdir()}/muziekquiz-test-`);
process.env.GAME_FILE = `${dir}/game.json`;
process.env.SETTINGS_FILE = `${dir}/settings.json`;
process.env.QUIZ_DIR ??= `${dir}/quizzes`;
