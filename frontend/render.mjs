import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import Landing from './pages/Landing.jsx';
import Registration from './pages/Registration.jsx';
import Organizer from './pages/Organizer.jsx';
import OrganizerSignIn from './pages/OrganizerSignIn.jsx';
import NotFound from './pages/NotFound.jsx';

export function renderPages() {
  const components = { landing: Landing, registration: Registration, organizer: Organizer, 'organizer-sign-in': OrganizerSignIn, 'not-found': NotFound };
  return Object.fromEntries(Object.entries(components).map(([name, Component]) => {
    const markup = renderToStaticMarkup(createElement(Component));
    return [name, markup.startsWith('<!DOCTYPE') ? markup : `<!doctype html>${markup}`];
  }));
}
