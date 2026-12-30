import type { ReactNode } from 'react';

const PATHS = {
  play: 'M7 4.5v15l12.5-7.5z', pause: 'M7 5h3.6v14H7zM13.4 5H17v14h-3.6z', next: 'M5 5l10 7-10 7zM16.5 5H19v14h-2.5z', previous: 'M19 5L9 12l10 7zM5 5h2.5v14H5z',
};
const LINES = {
  left: 'M15 5l-7 7 7 7', right: 'M9 5l7 7-7 7',
  spines: 'M4 4v16M9 4v16M14 4l5 16', covers: 'M3 4h16v16H3zM21 7v10M8 12a3 3 0 1 0 6 0 3 3 0 1 0-6 0',
  shuffle: 'M3 7h3.5c5 0 6 10 11 10H21M18 14l3 3-3 3M3 17h3.5c1.8 0 3-1.3 4-3M13.5 10c1-1.7 2.2-3 4-3H21M18 4l3 3-3 3', close: 'M6 6l12 12M18 6L6 18',
  look: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.5v5M9 14.5v5', full: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5', leave: 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5',
  moon: 'M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z', sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4',
  centre: 'M4 9V6a2 2 0 0 1 2-2h3M15 4h3a2 2 0 0 1 2 2v3M20 15v3a2 2 0 0 1-2 2h-3M9 20H6a2 2 0 0 1-2-2v-3M12 9.2a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6z', phone: 'M8 3h8a1.5 1.5 0 0 1 1.5 1.5v15A1.5 1.5 0 0 1 16 21H8a1.5 1.5 0 0 1-1.5-1.5v-15A1.5 1.5 0 0 1 8 3zM11 18h2', laptop: 'M5 5h14v10H5zM2.5 19h19',
  speaker: 'M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11',
};
export type IconName = keyof typeof PATHS | keyof typeof LINES;

export function Icon({ name }: { name: IconName }) {
  const solid = name in PATHS;
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill={solid ? 'currentColor' : 'none'} stroke={solid ? 'none' : 'currentColor'} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d={solid ? PATHS[name as keyof typeof PATHS] : LINES[name as keyof typeof LINES]} />
    </svg>
  );
}

export function IconButton({ icon, label, onClick, pressed, big }: { icon: IconName; label: string; onClick: () => void; pressed?: boolean; big?: boolean }) {
  return <button type="button" className={big ? 'icon big' : 'icon'} aria-label={label} title={label} aria-pressed={pressed} onClick={onClick}><Icon name={icon} /></button>;
}

/** A panel on the right, or from below on a phone */
export function Panel({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <aside className="panel" aria-label={title}>
      <div className="panel-top"><IconButton icon="close" label="Close" onClick={onClose} /></div>
      {children}
    </aside>
  );
}
