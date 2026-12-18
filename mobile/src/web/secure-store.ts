// Browser-preview stand-in for expo-secure-store (which has no web support). Used only by the web build, via metro.config.js.
export const getItemAsync = async (k: string) => localStorage.getItem(k);
export const setItemAsync = async (k: string, v: string) => { localStorage.setItem(k, v); };
export const deleteItemAsync = async (k: string) => { localStorage.removeItem(k); };
