import React from 'react';

/**
 * Placeholder component showing the current "Intelligence Level".
 * This is a static badge; later it can be wired to real data.
 */
const IntelligenceLevel: React.FC = () => {
  const level = 85; // placeholder %
  return (
    <div style={{
      marginTop: 24,
      padding: '8px 16px',
      background: 'rgba(255,255,255,0.12)',
      color: '#fff',
      borderRadius: 999,
      display: 'inline-block',
      fontWeight: 600,
      fontSize: 14,
    }}>
      Intelligence Level: {level}%
    </div>
  );
};

export default IntelligenceLevel;
