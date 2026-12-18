import React from 'react';
import { useLanguage } from '../../i18n/LanguageContext';

const LoadingSpinner = ({ text = 'लोड होत आहे...' }) => {
  const { tr } = useLanguage();
  return (
  <div style={{ textAlign: 'center', padding: '20px' }}>
    <i className="fa-solid fa-spinner fa-spin fa-2x" style={{ color: 'var(--primary)', marginBottom: '10px' }}></i>
    <div>{tr(text)}</div>
  </div>
  );
};

export default LoadingSpinner;
