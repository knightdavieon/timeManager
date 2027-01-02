/** Line icons, drawn here so that nothing has to be downloaded. */
const PATHS = {
  home: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z',
  calendar: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  copy: 'M8 8h12v12H8zM4 16V4h12',
  sheet: 'M5 3h14v18H5zM9 8h6M9 12h6M9 16h4',
  warn: 'M12 4 2.5 20h19zM12 10v5M12 17.5v.5',
  inbox: 'M4 13l3-8h10l3 8v6H4zM4 13h5l1 3h4l1-3h5',
  pay: 'M3 6h18v12H3zM12 9.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 0 0 0-5M6 9v.01M18 15v.01',
  rate: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4',
  people:
    'M9 5a3.5 3.5 0 1 0 0 7a3.5 3.5 0 0 0 0-7M2.5 20c0-4 3-6 6.500-6s6.500 2 6.500 6M16 5.5a3.5 3.5 0 0 1 0 6.500M18 14.5c2 .8 3.500 2.500 3.500 5.500',
  tablet: 'M5 3h14v18H5zM11 18h2',
  image: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15 8.5v.01',
  key: 'M8 11a4 4 0 1 0 0 8a4 4 0 0 0 0-8M11 12l9-9M16 7l3 3',
  menu: 'M4 7h16M4 12h16M4 17h16',
  check: 'M5 12.5l4.500 4.500L19 7.500',
  clock: 'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18M12 7v5l3 2',
  sign: 'M5 3h9l5 5v5M5 3v18h6M14 3v5h5M9 12h5M13 21l1-4 6-6 3 3-6 6z',
  lock: 'M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3',
  link: 'M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1',
  person: 'M12 4a4 4 0 1 0 0 8a4 4 0 0 0 0-8M4 21c0-4.500 3.500-7 8-7s8 2.500 8 7',
  back: 'M9 6h11v12H9l-6-6zM12 10l4 4M16 10l-4 4',
  print: 'M7 9V3h10v6M7 17H4V9h16v8h-3M7 14h10v7H7z',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 24 }: { name: IconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
