import React, { createContext, useContext, useState, useCallback, useEffect } from 'react';
import '../toast.css';

export type ToastIntent = 'success' | 'error' | 'info' | 'warning';

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface Toast {
  id: string;
  title: string;
  message?: string;
  intent: ToastIntent;
  action?: ToastAction;
  duration?: number;
}

interface ToastContextType {
  showToast: (title: string, message?: string, intent?: ToastIntent, action?: ToastAction, duration?: number) => void;
}

const ToastContext = createContext<ToastContextType | undefined>(undefined);

export const useToast = () => {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error('useToast must be used within ToastProvider');
  }
  return context;
};

const ToastItem: React.FC<{ toast: Toast; onDismiss: (id: string) => void }> = ({ toast, onDismiss }) => {
  const [progress, setProgress] = useState(100);
  const duration = toast.duration || 5000;

  useEffect(() => {
    const startTime = Date.now();
    const interval = setInterval(() => {
      const elapsed = Date.now() - startTime;
      const remaining = Math.max(0, 100 - (elapsed / duration) * 100);
      setProgress(remaining);
      
      if (remaining === 0) {
        clearInterval(interval);
      }
    }, 16); // ~60fps

    const timeout = setTimeout(() => {
      onDismiss(toast.id);
    }, duration);

    return () => {
      clearInterval(interval);
      clearTimeout(timeout);
    };
  }, [toast.id, duration, onDismiss]);

  return (
    <div className={`toast toast-${toast.intent}`}>
      <div className="toast-icon">
        {toast.intent === 'success' && '✓'}
        {toast.intent === 'error' && '✕'}
        {toast.intent === 'warning' && '⚠'}
        {toast.intent === 'info' && 'ℹ'}
      </div>
      <div className="toast-content">
        <div className="toast-title">{toast.title}</div>
        {toast.message && <div className="toast-message">{toast.message}</div>}
      </div>
      {toast.action && (
        <button 
          className="toast-action-button" 
          onClick={(e) => {
            e.stopPropagation();
            toast.action!.onClick();
          }}
        >
          {toast.action.label}
        </button>
      )}
      <button 
        className="toast-close-button" 
        onClick={(e) => {
          e.stopPropagation();
          onDismiss(toast.id);
        }}
        aria-label="Close"
      >
        ✕
      </button>
      <div className="toast-progress-bar" style={{ width: `${progress}%` }} />
    </div>
  );
};

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const showToast = useCallback((
    title: string, 
    message?: string, 
    intent: ToastIntent = 'info', 
    action?: ToastAction,
    duration?: number
  ) => {
    const id = Math.random().toString(36).substring(2, 9);
    const newToast: Toast = { id, title, message, intent, action, duration };
    
    setToasts(prev => [...prev, newToast]);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts(prev => prev.filter(t => t.id !== id));
  }, []);

  return (
    <ToastContext.Provider value={{ showToast }}>
      {children}
      <div className="toast-container">
        {toasts.map(toast => (
          <ToastItem key={toast.id} toast={toast} onDismiss={dismissToast} />
        ))}
      </div>
    </ToastContext.Provider>
  );
};
