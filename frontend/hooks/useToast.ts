import { useState, useCallback, useRef } from 'react';
import { ToastType } from '../components/common/Toast';

export const useToast = () => {
  const [toast, setToast] = useState<{ message: string; type: ToastType; isVisible: boolean }>({
    message: '',
    type: 'success',
    isVisible: false,
  });

  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((message: string, type: ToastType = 'success') => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
    }

    setToast({ message, type, isVisible: true });

    timerRef.current = setTimeout(() => {
      setToast(prev => ({ ...prev, isVisible: false }));
    }, 3000); // 3 seconds auto-hide
  }, []);

  const hideToast = useCallback(() => {
    setToast(prev => ({ ...prev, isVisible: false }));
  }, []);

  return {
    toast,
    showToast,
    hideToast
  };
};