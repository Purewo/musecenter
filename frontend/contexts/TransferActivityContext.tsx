import { createContext, useContext } from 'react';
import { getTransferActivity } from '../utils/transferActivity';

export const TransferActivityContext = createContext(getTransferActivity([], []));
/** Consume under App's provider. Do not instantiate useDownloads/useUploads again. */
export const useTransferActivity = () => useContext(TransferActivityContext);
