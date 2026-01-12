import React from 'react';
import ReactDOM from 'react-dom/client';
import {
  FluentProvider,
  webDarkTheme,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import { TerminalView } from './components/TerminalView';
import { ToastProvider } from './components/Toast';
import './toast.css';

const useStyles = makeStyles({
  app: {
    display: 'flex',
    flexDirection: 'column',
    height: '100vh',
    backgroundColor: tokens.colorNeutralBackground1,
    color: tokens.colorNeutralForeground1,
  },
});

const App: React.FC = () => {
  const styles = useStyles();

  return (
    <FluentProvider theme={webDarkTheme} className={styles.app} targetDocument={document}>
      <ToastProvider>
        <TerminalView />
      </ToastProvider>
    </FluentProvider>
  );
};

const root = ReactDOM.createRoot(document.getElementById('root')!);
root.render(<App />);
