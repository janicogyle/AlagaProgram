'use client';
import { createContext, useContext } from 'react';
export const BeneficiaryIdentityContext = createContext(null);
export function useBeneficiaryResidentId() {
  const id = useContext(BeneficiaryIdentityContext);
  if (!id) throw new Error('Your session has expired. Please sign in again.');
  return id;
}
