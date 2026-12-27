import { Alert, Linking } from 'react-native';

export const SERVER_GUIDE_URL =
  'https://github.com/miasK3011/app-financas/blob/main/server/README.md';
export const PLUGGY_PASSPORT_URL = 'https://meu.pluggy.ai';

export function openLink(url: string): void {
  Linking.openURL(url).catch(() => Alert.alert('Não foi possível abrir o navegador', url));
}
