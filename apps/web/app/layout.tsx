import type { Metadata } from 'next';
import React from 'react';
import './globals.css';
import { AuthProvider } from '../lib/auth';
import { ToastProvider } from '../components/Toast';
import Navbar from '../components/Navbar';

export const metadata: Metadata = {
  title: 'CampusPass — College events, made easy',
  description:
    'Discover fests, hackathons, workshops and talks on your campus. CampusPass is the college event ticketing and management platform.',
  referrer: 'no-referrer',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <AuthProvider>
          <ToastProvider>
            <Navbar />
            {children}
          </ToastProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
