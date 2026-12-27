/** Belong to the icons of the application, but are only needed by whoever writes. */
export const textIcons = {
  bold: 'M6.5 4.2v11.6M6.5 4.2h4.2a2.8 2.8 0 0 1 0 5.6H6.5M10.7 9.8h.6a3 3 0 0 1 0 6H8.6',
  italic: 'M8.4 4.2h5.4M6.2 15.8h5.4M11.4 4.2L8.6 15.8',
  underline: 'M6 3.8v5.6a4 4 0 0 0 8 0V3.8M5 16.6h10',
  strike:
    'M13.6 6.2A3.8 3.8 0 0 0 10 4.2c-2 0-3.6 1-3.6 2.8M3.8 10h12.4M12.6 11.4c.7.5 1.1 1.1 1.1 1.9 0 1.6-1.6 2.6-3.7 2.6a4.2 4.2 0 0 1-4-2.2',
  bullet: 'M8 5.5h8M8 10h8M8 14.5h5M4.4 5.5h.01M4.4 10h.01M4.4 14.5h.01',
  number:
    'M9 5.5h7M9 14.5h5M3.8 4.6l1.4-.9v4M3.8 12.7a1.2 1.2 0 0 1 2.4.2c0 1.2-2.4 1.8-2.4 3.2h2.6',
  check: 'M10.5 5.5H16M10.5 14.5H15M3.8 5.6l1.5 1.5 2.7-3.2M3.8 14.6l1.5 1.5L8 12.9',
  indent: 'M4 4.5h12M9.5 10H16M4 15.5h12M4 8l2.4 2L4 12',
  outdent: 'M4 4.5h12M9.5 10H16M4 15.5h12M6.4 8L4 10l2.4 2',
} as const;

export type TextIconName = keyof typeof textIcons;
