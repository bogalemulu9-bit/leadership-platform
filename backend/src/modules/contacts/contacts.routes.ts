import { Router } from 'express';
import { requireAuth, requirePasswordChanged, requirePermission } from '../../middleware/auth';
import { requireModule } from '../../middleware/module';
import * as ctrl from './contacts.controller';

// Two address books: the office directory (Head Office contacts, shared across the organisation)
// and "my contacts" (private to each person, with follow-up dates; a copy can be sent to a colleague).
export const contactsRouter = Router();
contactsRouter.use(requireAuth, requirePasswordChanged, requireModule('contacts'));

const MINE = requirePermission('notes.use');
contactsRouter.get('/mine', MINE, ctrl.listMine);
contactsRouter.post('/mine', MINE, ctrl.createMine);
contactsRouter.patch('/mine/:id', MINE, ctrl.updateMine);
contactsRouter.delete('/mine/:id', MINE, ctrl.removeMine);
contactsRouter.post('/mine/:id/send', MINE, ctrl.sendMine);

const OFFICE = requirePermission('contacts.use');
contactsRouter.get('/', OFFICE, ctrl.list);
contactsRouter.post('/', OFFICE, ctrl.create);
contactsRouter.patch('/:id', OFFICE, ctrl.update);
contactsRouter.delete('/:id', OFFICE, ctrl.remove);
