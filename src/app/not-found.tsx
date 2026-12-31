import type { Metadata } from 'next';
import { NotFoundFrame } from '@/components/snow/not-found-frame';

export const metadata: Metadata = {
  title: '404 — SNOW',
  description: 'An interactive 404 experience from SNOW',
};

export default function NotFound() {
  return <NotFoundFrame />;
}
