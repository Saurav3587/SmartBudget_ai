import React, { useState, useEffect, useCallback } from 'react';
import {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  SafeAreaView,
  Platform,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';

import type { DashboardData, Income, Expense, Holding, WatchlistItem } from './src/types';
import {
  fetchDashboardData,
  fetchIncomes,
  fetchExpenses,
  addIncome,
  addExpense,
  deleteExpense,
  fetchHoldings,
  addHolding,
  fetchWatchlist,
} from './src/services/api';

import { DashboardScreen } from './src/screens/DashboardScreen';
import { TransactionsScreen } from './src/screens/TransactionsScreen';
import { AdvisorScreen } from './src/screens/AdvisorScreen';
import { InvestmentsScreen } from './src/screens/InvestmentsScreen';
import { TransactionModal } from './src/components/TransactionModal';

export default function App() {
  const [activeTab, setActiveTab] = useState<'dashboard' | 'transactions' | 'advisor' | 'investments'>('dashboard');
  const [isBalanceHidden, setIsBalanceHidden] = useState<boolean>(false);
  const [isModalVisible, setIsModalVisible] = useState<boolean>(false);

  // Data states
  const [dashboardData, setDashboardData] = useState<DashboardData | null>(null);
  const [incomes, setIncomes] = useState<Income[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [holdings, setHoldings] = useState<Holding[]>([]);
  const [watchlist, setWatchlist] = useState<WatchlistItem[]>([]);

  const loadData = useCallback(async () => {
    try {
      const [dash, incs, exps, hlds, wtch] = await Promise.all([
        fetchDashboardData(),
        fetchIncomes(),
        fetchExpenses(),
        fetchHoldings(),
        fetchWatchlist(),
      ]);
      setDashboardData(dash);
      setIncomes(incs);
      setExpenses(exps);
      setHoldings(hlds);
      setWatchlist(wtch);
    } catch {
      // Handled in api fallback layer
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleAddIncome = async (data: { amount: number; source: string }) => {
    await addIncome(data);
    loadData();
  };

  const handleAddExpense = async (data: { amount: number; category: string; description?: string }) => {
    await addExpense(data);
    loadData();
  };

  const handleDeleteExpense = async (id: number) => {
    await deleteExpense(id);
    loadData();
  };

  const handleAddHolding = async (data: { asset_name: string; asset_symbol: string; quantity: number; average_buy_price: number }) => {
    await addHolding(data);
    loadData();
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="dark" />

      {/* Screen View Container */}
      <View style={styles.container}>
        {activeTab === 'dashboard' && (
          <DashboardScreen
            data={dashboardData}
            incomes={incomes}
            expenses={expenses}
            isBalanceHidden={isBalanceHidden}
            onTogglePrivacy={() => setIsBalanceHidden(!isBalanceHidden)}
            onOpenAddModal={() => setIsModalVisible(true)}
            onNavigateToTab={(tab: string) => setActiveTab(tab as any)}
          />
        )}

        {activeTab === 'transactions' && (
          <TransactionsScreen
            incomes={incomes}
            expenses={expenses}
            isBalanceHidden={isBalanceHidden}
            onDeleteExpense={handleDeleteExpense}
            onOpenAddModal={() => setIsModalVisible(true)}
          />
        )}

        {activeTab === 'advisor' && (
          <AdvisorScreen dashboardData={dashboardData} />
        )}

        {activeTab === 'investments' && (
          <InvestmentsScreen
            holdings={holdings}
            watchlist={watchlist}
            isBalanceHidden={isBalanceHidden}
            onAddHolding={handleAddHolding}
          />
        )}
      </View>

      {/* Bottom Tab Bar (Figma Warm Light Mode) */}
      <View style={styles.tabBar}>
        <TouchableOpacity
          style={styles.tabItem}
          onPress={() => setActiveTab('dashboard')}
        >
          <Ionicons
            name={activeTab === 'dashboard' ? 'home' : 'home-outline'}
            size={22}
            color={activeTab === 'dashboard' ? '#B87B20' : '#8C857B'}
          />
          <Text style={[styles.tabLabel, activeTab === 'dashboard' && styles.tabLabelActive]}>
            Home
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.tabItem}
          onPress={() => setActiveTab('transactions')}
        >
          <Ionicons
            name={activeTab === 'transactions' ? 'receipt' : 'receipt-outline'}
            size={22}
            color={activeTab === 'transactions' ? '#B87B20' : '#8C857B'}
          />
          <Text style={[styles.tabLabel, activeTab === 'transactions' && styles.tabLabelActive]}>
            Ledger
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.tabItem}
          onPress={() => setActiveTab('advisor')}
        >
          <Ionicons
            name={activeTab === 'advisor' ? 'sparkles' : 'sparkles-outline'}
            size={22}
            color={activeTab === 'advisor' ? '#B87B20' : '#8C857B'}
          />
          <Text style={[styles.tabLabel, activeTab === 'advisor' && styles.tabLabelActive]}>
            AI Advisor
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.tabItem}
          onPress={() => setActiveTab('investments')}
        >
          <Ionicons
            name={activeTab === 'investments' ? 'trending-up' : 'trending-up-outline'}
            size={22}
            color={activeTab === 'investments' ? '#B87B20' : '#8C857B'}
          />
          <Text style={[styles.tabLabel, activeTab === 'investments' && styles.tabLabelActive]}>
            Portfolio
          </Text>
        </TouchableOpacity>
      </View>

      {/* Transaction Modal */}
      <TransactionModal
        visible={isModalVisible}
        onClose={() => setIsModalVisible(false)}
        onAddIncome={handleAddIncome}
        onAddExpense={handleAddExpense}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#FBF9F5',
    paddingTop: Platform.OS === 'android' ? 32 : 0,
  },
  container: {
    flex: 1,
    backgroundColor: '#FBF9F5',
  },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#EBE6DE',
    paddingVertical: 10,
    paddingBottom: Platform.OS === 'ios' ? 24 : 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 8,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  tabLabel: {
    fontSize: 10,
    fontWeight: '600',
    color: '#8C857B',
  },
  tabLabelActive: {
    color: '#B87B20',
    fontWeight: '700',
  },
});
