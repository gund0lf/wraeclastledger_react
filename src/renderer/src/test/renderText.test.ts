import { createElement } from 'react';
import { expect, it } from 'vitest';
import { renderText } from './renderText';

it('reads nested text and decodes literal symbols without including attributes', () => {
  const label = createElement('span', { title: 'hidden > value' }, 'A & B');
  expect(renderText(createElement('div', null, label, ' < C'))).toBe('A & B < C');
});
