import {
  Lora_500Medium,
  Lora_500Medium_Italic,
  Lora_600SemiBold,
  Lora_700Bold,
} from '@expo-google-fonts/lora';
import {
  Manrope_400Regular,
  Manrope_500Medium,
  Manrope_600SemiBold,
  Manrope_700Bold,
} from '@expo-google-fonts/manrope';
import { useMigrations } from 'drizzle-orm/expo-sqlite/migrator';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { TamaguiProvider } from 'tamagui';

import { db } from '@/db/client';
import migrations from '@/db/migrations/migrations';
import { seedPredefinedCategories } from '@/db/seed';
import { refreshMissingLogos } from '@/repositories/logoMaintenance';
import { syncAll } from '@/repositories/openFinanceRepository';
import { generatePendingCharges } from '@/repositories/subscriptionsRepository';
import tamaguiConfig from '@/theme/tamagui.config';

/**
 * Root layout: gates the whole navigation tree behind (1) the Drizzle
 * migration run, (2) the predefined-categories seed and (3) the
 * Manrope/Lora fonts, per research.md's "Migrations do Drizzle no boot
 * do Expo" decision and design-brief.md §3.1. No failure state is ever
 * silent — a broken migration, a failed seed or a missing font all
 * fail loudly here instead of corrupting data or falling back to a
 * system font mid-app.
 */
export default function RootLayout() {
  const { success: migrationsReady, error: migrationError } = useMigrations(db, migrations);
  const [fontsLoaded, fontError] = useFonts({
    Manrope_400Regular,
    Manrope_500Medium,
    Manrope_600SemiBold,
    Manrope_700Bold,
    Lora_500Medium,
    Lora_500Medium_Italic,
    Lora_600SemiBold,
    Lora_700Bold,
  });
  const [seedReady, setSeedReady] = useState(false);
  const [seedError, setSeedError] = useState<Error | null>(null);

  useEffect(() => {
    if (!migrationsReady) return;
    seedPredefinedCategories()
      .then(() => setSeedReady(true))
      .catch(setSeedError);
  }, [migrationsReady]);

  // FR-017: geração idempotente das cobranças de assinatura pendentes
  // do mês — roda em segundo plano a cada abertura do app; uma falha
  // aqui não deve travar o boot (só tenta de novo na próxima abertura).
  useEffect(() => {
    if (!seedReady) return;
    generatePendingCharges()
      .catch((error) => {
        console.error('[assinaturas] falha ao gerar cobranças pendentes', error);
      })
      // FR-020: em segundo plano; erros aparecem só em Open Finance.
      .then(() => syncAll({ forcar: false }))
      .catch(() => {});
    // FR-060: move logotipos do cache legado e rebaixa os que sumiram.
    refreshMissingLogos().catch(() => {});
  }, [seedReady]);

  const error = migrationError ?? seedError ?? fontError;
  if (error) {
    return (
      <View style={styles.center}>
        <Text style={styles.errorTitle}>Não foi possível iniciar o app</Text>
        <Text style={styles.errorMessage}>{error.message}</Text>
      </View>
    );
  }

  if (!migrationsReady || !seedReady || !fontsLoaded) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" />
      </View>
    );
  }

  return (
    // Compras · MonthNavigator (002-central-de-compras) usa GestureDetector/
    // Gesture.Pan do react-native-gesture-handler pro swipe entre meses —
    // isso exige a árvore inteira dentro de um GestureHandlerRootView, ou
    // ele quebra em runtime ao renderizar a tela (expo-router não faz esse
    // wrap sozinho).
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <TamaguiProvider config={tamaguiConfig} defaultTheme="light">
          {/* Android moderno (RN 0.86) desenha edge-to-edge por padrão — a
              barra de status vira transparente sobre o conteúdo. "dark"
              deixa os ícones dela escuros, legíveis sobre o fundo claro do
              app (--color-bg); cada tela cobre a faixa da própria barra de
              status com fundo sólido via `components/Screen.tsx`. */}
          <StatusBar style="dark" />
          <Stack screenOptions={{ headerShown: false }}>
            <Stack.Screen name="(tabs)" />
            {/* Fora de qualquer tab de propósito — reaproveitadas por Início
                (Faturas do mês/Melhor cartão/Transações recentes/FAB,
                Consumo mensal/Editar renda), Mais·Renda e Cartões, então
                precisam viver no stack raiz (ver comentário em
                (tabs)/cartoes/_layout.tsx sobre o bug de tab cruzada que
                isso corrige). */}
            <Stack.Screen name="nova-compra/index" />
            <Stack.Screen name="nova-compra/categoria" options={{ presentation: 'modal' }} />
            <Stack.Screen name="nova-compra/estabelecimento" options={{ presentation: 'modal' }} />
            <Stack.Screen name="nova-compra/divisao-manual" options={{ presentation: 'modal' }} />
            <Stack.Screen
              name="nova-compra/divisao-vinculada"
              options={{ presentation: 'modal' }}
            />
            <Stack.Screen name="compra/[compraId]" />
            <Stack.Screen name="cartao/[cardId]/index" />
            <Stack.Screen name="cartao/[cardId]/editar" />
            <Stack.Screen name="cartao/[cardId]/fatura/[invoiceId]" />
            <Stack.Screen name="cartao/importar-csv/index" />
            <Stack.Screen name="cartao/importar-csv/resultado" />
            {/* Raiz: abertas pela importação (Cartões) e por Mais. */}
            <Stack.Screen name="conciliacao/revisar" />
            <Stack.Screen name="conciliacao/importacoes" />
            <Stack.Screen name="conciliacao/duplicatas" />
            <Stack.Screen
              name="conciliacao/novo-estabelecimento"
              options={{ presentation: 'modal' }}
            />
            <Stack.Screen name="open-finance/index" />
            <Stack.Screen name="open-finance/servidor" />
            <Stack.Screen name="open-finance/banco" />
            <Stack.Screen name="open-finance/cartoes" />
            <Stack.Screen name="open-finance/novo-cartao" />
            <Stack.Screen name="renda/index" />
            <Stack.Screen name="renda/nova-entrada" options={{ presentation: 'modal' }} />
          </Stack>
        </TamaguiProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    padding: 24,
  },
  errorTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  errorMessage: {
    fontSize: 13,
    color: '#6C6C6D',
    textAlign: 'center',
  },
});
