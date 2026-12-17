import { createContext, useContext } from 'react';

export const AuthContext = createContext({ enabled: false });
export const useIdentity = () => useContext(AuthContext);
