import type { Metadata } from 'next';
import React from 'react';
export const metadata: Metadata = { title: 'CampusPass', description: 'College event tickets and campus experiences' };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body style={{margin:0,background:'#f5f8fc'}}>{children}</body></html>;
}
