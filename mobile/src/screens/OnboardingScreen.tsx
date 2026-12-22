import React from 'react';
import type { Profile } from '../data/session';
import { AuthForm } from './AuthForm';

/** After the splash, straight to log in / sign up (the form has its own Log in | Sign up switch). */
export function OnboardingScreen({ onDone }: { onDone: (p: Profile) => void; startAtForm?: boolean }) {
  return <AuthForm initial="login" onDone={onDone} />;
}
