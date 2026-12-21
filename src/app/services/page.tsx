import { redirect } from 'next/navigation';

// The services page is now the home page. Old links to /services land there.
export default function ServicesMoved() {
  redirect('/');
}
