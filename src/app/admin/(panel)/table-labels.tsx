'use client';
import { useEffect } from 'react';

/**
 * On a phone, admin tables turn into stacked cards (see .admin-main table in globals.css).
 * Each cell needs its column name to show beside the value, so this copies the header text
 * onto every cell as data-label, and again whenever the page's data refreshes.
 */
export function TableLabels() {
  useEffect(() => {
    const root = document.querySelector('.admin-main');
    if (!root) return;
    const label = () => {
      root.querySelectorAll('table').forEach((table) => {
        const heads = Array.from(table.querySelectorAll('thead th')).map((th) => th.textContent?.trim() ?? '');
        if (!heads.length) return;
        table.querySelectorAll('tbody tr').forEach((tr) => {
          Array.from(tr.children).forEach((td, i) => {
            const want = (td as HTMLTableCellElement).colSpan > 1 ? '' : heads[i] ?? '';
            if (td.getAttribute('data-label') !== want) td.setAttribute('data-label', want);
          });
        });
      });
    };
    label();
    const watch = new MutationObserver(label);
    watch.observe(root, { childList: true, subtree: true });
    return () => watch.disconnect();
  }, []);
  return null;
}
