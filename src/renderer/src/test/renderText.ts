import { parseFragment, defaultTreeAdapter, type DefaultTreeAdapterTypes } from 'parse5';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

function textContent(node: DefaultTreeAdapterTypes.Node): string {
  if (defaultTreeAdapter.isTextNode(node)) return node.value;
  return 'childNodes' in node ? node.childNodes.map(textContent).join('') : '';
}

export function renderText(element: ReactNode): string {
  return textContent(parseFragment(renderToStaticMarkup(element)));
}
