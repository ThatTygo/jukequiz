// Editor-acties (via de host-socket, dus alleen met de host-sleutel).
import type { Quiz } from '../shared/types.ts';
import * as game from './game.ts';
import * as quizzes from './quizzes.ts';

export interface EditHooks {
  /** De geladen quiz is aangepast: opnieuw uitzenden; `pause` als de tv moet stoppen. */
  gameChanged(pause: boolean): void;
}

export async function handleEdit(msg: { action: string; [k: string]: any }, hooks: EditHooks): Promise<unknown> {
  switch (msg.action) {
    case 'list':
      return { quizzes: quizzes.list(), backup: quizzes.backup, loaded: game.state.quizFile, phase: game.state.phase };
    case 'read':
      return quizzes.read(msg.file);
    case 'save': {
      const quiz = msg.quiz as Quiz;
      quizzes.save(msg.file, quiz, msg.message || undefined);
      if (msg.file === game.state.quizFile) hooks.gameChanged(game.applyQuiz(msg.file, quiz));
      return { quiz: quizzes.read(msg.file) };
    }
    case 'history':
      return quizzes.history(msg.file);
    case 'restore': {
      const quiz = quizzes.restore(msg.file, msg.rev);
      if (msg.file === game.state.quizFile) hooks.gameChanged(game.applyQuiz(msg.file, quiz));
      return quiz;
    }
    case 'createEmpty':
      return quizzes.createEmpty(String(msg.title ?? ''));
    case 'copy':
      return quizzes.copy(msg.file, String(msg.title ?? ''));
    case 'rename': {
      const to = quizzes.rename(msg.file, msg.to);
      if (game.state.quizFile === msg.file) (game.state.quizFile = to), hooks.gameChanged(false);
      return to;
    }
    case 'remove':
      quizzes.remove(msg.file);
      return true;
    default:
      throw new Error(`Onbekende editor-actie: ${msg.action}`);
  }
}
