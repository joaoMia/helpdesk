import test from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Account } from '../src/pages/account';

test('aviso demonstrativo fica no layout vertical dos detalhes para os três perfis', () => {
  const previousReact = Object.getOwnPropertyDescriptor(globalThis, 'React');
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const previousDocument = Object.getOwnPropertyDescriptor(
    globalThis,
    'document',
  );
  try {
    Object.defineProperty(globalThis, 'React', {
      configurable: true,
      value: React,
    });
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: { documentElement: { dataset: { theme: 'light' } } },
    });
    for (const role of ['ADMIN', 'TECHNICIAN', 'REQUESTER'] as const) {
      for (const page of ['chamado', 'projetos']) {
        Object.defineProperty(globalThis, 'window', {
          configurable: true,
          value: {
            location: {
              hash: `#/${role.toLowerCase()}/${page}/90000000-0000-4000-8000-000000000001`,
            },
          },
        });
        const props = {
          user: {
            id: '90000000-0000-4000-8000-000000000001',
            name: 'Teste',
            email: 'teste@example.invalid',
            role,
            mustChangePassword: false,
          },
          logout: () => {},
          busy: false,
          error: '',
          children: createElement(
            'div',
            { className: 'ticket-detail' },
            'Detalhe',
          ),
        };
        const demo = renderToStaticMarkup(
          createElement(Account, { ...props, demoEnabled: true }),
        );
        assert.match(
          demo,
          /class="ticket-detail-content ticket-detail-content-with-notice"[^>]*><p class="info-note text-xs" role="note">[\s\S]*?<\/p><div class="ticket-detail">Detalhe<\/div>/,
        );
        const normal = renderToStaticMarkup(
          createElement(Account, { ...props, demoEnabled: false }),
        );
        assert.match(
          normal,
          /class="ticket-detail-content"[^>]*><div class="ticket-detail">Detalhe<\/div>/,
        );
        assert.doesNotMatch(
          normal,
          /ticket-detail-content-with-notice|role="note"/,
        );
      }
    }
  } finally {
    if (previousReact)
      Object.defineProperty(globalThis, 'React', previousReact);
    else Reflect.deleteProperty(globalThis, 'React');
    if (previousWindow)
      Object.defineProperty(globalThis, 'window', previousWindow);
    else Reflect.deleteProperty(globalThis, 'window');
    if (previousDocument)
      Object.defineProperty(globalThis, 'document', previousDocument);
    else Reflect.deleteProperty(globalThis, 'document');
  }
});
