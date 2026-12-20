import { Router } from 'express';
import { requireAuth, requirePasswordChanged, requirePermission } from '../../middleware/auth';
import { requireModule } from '../../middleware/module';
import * as ctrl from './notes.controller';

// Notes are private to their owner, unless the owner shares one with chosen people.
export const notesRouter = Router();
notesRouter.use(requireAuth, requirePasswordChanged, requireModule('notes'), requirePermission('notes.use'));
notesRouter.get('/', ctrl.list);
notesRouter.get('/people', ctrl.people);
notesRouter.post('/', ctrl.create);
notesRouter.get('/:id', ctrl.get);
notesRouter.patch('/:id', ctrl.update);
notesRouter.delete('/:id', ctrl.remove);
/** Turn a line of a note into a task. */
notesRouter.post('/:id/to-task', ctrl.toTask);
notesRouter.put('/:id/shares', ctrl.setShares);
notesRouter.post('/:id/leave', ctrl.leave);
