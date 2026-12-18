import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { getAdminMe, getSetupStatus, getActiveOwners } from '../api/adminApi';

const DEFAULT_STALL = { stallName: 'गणपती बुकिंग' };

export const AuthContext = createContext(null);

export const AuthProvider = ({ children }) => {
  const [token, setToken] = useState(localStorage.getItem('ganpati_admin_token') || null);
  const [adminUser, setAdminUser] = useState(null);
  const [activeStall, setActiveStall] = useState(DEFAULT_STALL);
  const [isConfigured, setIsConfigured] = useState(true);
  const [loading, setLoading] = useState(true);
  const [ownersList, setOwnersList] = useState([]);

  useEffect(() => {
    const onSessionChange = event => {
      if (event.key === 'ganpati_admin_token' && event.newValue !== token) {
        sessionStorage.removeItem('season');
        sessionStorage.removeItem('selectedStall');
        window.location.reload();
      }
    };
    window.addEventListener('storage', onSessionChange);
    return () => window.removeEventListener('storage', onSessionChange);
  }, [token]);

  const refreshOwnersList = useCallback(async () => {
    try {
      const names = await getActiveOwners();
      setOwnersList(names);
    } catch (err) {
      console.error("Owners list fetch error:", err);
    }
  }, []);

  const fetchStallAndSetup = async () => {
    try {
      const res = await getSetupStatus();
      setIsConfigured(res.isConfigured);
      if (res.stall) {
        setActiveStall(res.stall);
      }
    } catch (err) {
      console.error("Setup status fetch error:", err);
    }
  };

  useEffect(() => {
    const initAuth = async () => {
      await fetchStallAndSetup();
      if (token) {
        localStorage.setItem('ganpati_admin_token', token);
        try {
          const user = await getAdminMe();
          sessionStorage.setItem('season', user.season);
          setAdminUser(user);
          setActiveStall(user.stall);
          await refreshOwnersList();
        } catch (err) {
          console.error("Auth init error:", err);
          logout();
        }
      } else {
        localStorage.removeItem('ganpati_admin_token');
        setAdminUser(null);
      }
      setLoading(false);
    };
    initAuth();
  }, [token]);

  const login = (newToken, user = null, stall = null) => {
    localStorage.setItem('ganpati_admin_token', newToken);
    sessionStorage.removeItem('season');
    sessionStorage.removeItem('selectedStall');
    setLoading(true);
    setToken(newToken);
    if (user) setAdminUser(user);
    if (stall) setActiveStall(stall);
    setIsConfigured(true);
  };

  const switching = React.useRef(false);
  const switchStall = async (id, season) => {
    if (switching.current) throw new Error('Switch in progress');
    switching.current = true;
    try {
      const user = await getAdminMe({id,season});
      if (token !== localStorage.getItem('ganpati_admin_token')) throw new Error('Session changed');
      sessionStorage.setItem('selectedStall', user.stall.id);
      sessionStorage.setItem('season', user.season);
      setAdminUser(user);
      setActiveStall(user.stall);
      setOwnersList([]);
      await refreshOwnersList();
    } finally {
      switching.current = false;
    }
  };

  const logout = () => {
    localStorage.removeItem('ganpati_admin_token');
    sessionStorage.removeItem('season');
    sessionStorage.removeItem('selectedStall');
    setActiveStall(DEFAULT_STALL);
    setOwnersList([]);
    setToken(null);
    setAdminUser(null);
  };

  const updateActiveStall = (newStall) => {
    setActiveStall(prev => ({ ...prev, ...newStall }));
  };

  return (
    <AuthContext.Provider value={{
      token,
      adminUser,
      activeStall,
      isConfigured,
      loading,
      ownersList,
      login,
      logout,
      setAdminUser,
      updateActiveStall,
      fetchStallAndSetup,
      switchStall,
      refreshOwnersList
    }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
