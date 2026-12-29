'use client';
import { useEffect, useState } from 'react';

/** The "Install the app" task: the collect button only shows inside the installed app (opened from the home screen). */
export function AppTaskButton({ action, points }: { action: (f: FormData) => void; points: number }) {
  const [inApp, setInApp] = useState(false);
  useEffect(() => {
    setInApp(window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true);
  }, []);
  if (!inApp) return null;
  return (
    <form action={action}>
      <input type="hidden" name="task" value="app" />
      <input type="hidden" name="standalone" value="1" />
      <button className="sm">Get {points}</button>
    </form>
  );
}
