import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { DashboardData, Income, Expense } from '../types';
import { formatINR, formatDate } from '../utils/format';

interface DashboardScreenProps {
  data: DashboardData | null;
  incomes: Income[];
  expenses: Expense[];
  isBalanceHidden: boolean;
  onTogglePrivacy: () => void;
  onOpenAddModal: () => void;
  onNavigateToTab: (tab: string) => void;
}

export const DashboardScreen: React.FC<DashboardScreenProps> = ({
  data,
  incomes,
  expenses,
  isBalanceHidden,
  onTogglePrivacy,
  onOpenAddModal,
  onNavigateToTab,
}) => {
  const totalIncome = data?.total_income || 0;
  const totalExpenses = data?.total_expenses || 0;
  const balance = totalIncome - totalExpenses;
  const savingsRate = totalIncome > 0 ? Math.max(0, Math.round((balance / totalIncome) * 100)) : 0;
  const categories = data?.expense_categories || [];

  const recentTransactions = [
    ...incomes.map(i => ({ id: `inc-${i.id}`, type: 'income' as const, label: i.source, amount: i.amount, date: i.created_at })),
    ...expenses.map(e => ({ id: `exp-${e.id}`, type: 'expense' as const, label: e.category, amount: e.amount, date: e.created_at })),
  ].sort((a, b) => new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime()).slice(0, 4);

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      {/* 1. Header (Figma Warm Light Mode) */}
      <View style={styles.header}>
        <View>
          <Text style={styles.greetingText}>Build wealth with intelligence</Text>
          <Text style={styles.userNameText}>SmartBudget AI</Text>
        </View>

        <TouchableOpacity onPress={onTogglePrivacy} style={styles.iconBtn}>
          <Ionicons
            name={isBalanceHidden ? "eye-off-outline" : "eye-outline"}
            size={20}
            color={isBalanceHidden ? "#E11D48" : "#B87B20"}
          />
        </TouchableOpacity>
      </View>

      {/* 2. Primary Balance Card (Crisp White Card with Gold Highlights) */}
      <View style={styles.balanceCard}>
        <View style={styles.balanceHeader}>
          <Text style={styles.balanceLabel}>NET AVAILABLE LIQUIDITY</Text>
          <View style={styles.savingsRateBadge}>
            <Text style={styles.savingsRateText}>{savingsRate}% Saved</Text>
          </View>
        </View>

        <Text style={styles.balanceAmount}>
          {formatINR(balance, isBalanceHidden)}
        </Text>

        <View style={styles.divider} />

        <View style={styles.flowRow}>
          <View style={styles.flowItem}>
            <View style={[styles.flowIndicator, { backgroundColor: '#16A34A' }]} />
            <View>
              <Text style={styles.flowLabel}>Total Inflows</Text>
              <Text style={[styles.flowValue, { color: '#16A34A' }]}>
                +{formatINR(totalIncome, isBalanceHidden)}
              </Text>
            </View>
          </View>

          <View style={styles.flowItem}>
            <View style={[styles.flowIndicator, { backgroundColor: '#E11D48' }]} />
            <View>
              <Text style={styles.flowLabel}>Total Outflows</Text>
              <Text style={[styles.flowValue, { color: '#E11D48' }]}>
                -{formatINR(totalExpenses, isBalanceHidden)}
              </Text>
            </View>
          </View>
        </View>
      </View>

      {/* 3. Quick Action Buttons (Warm Sand/Ivory Card with Honey Gold Icons) */}
      <View style={styles.actionsRow}>
        <TouchableOpacity style={styles.actionBtn} onPress={onOpenAddModal}>
          <View style={[styles.actionIconBox, { backgroundColor: '#FDF6EC' }]}>
            <Ionicons name="add" size={20} color="#B87B20" />
          </View>
          <Text style={styles.actionBtnText}>Add Entry</Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.actionBtn} onPress={() => onNavigateToTab('advisor')}>
          <View style={[styles.actionIconBox, { backgroundColor: '#F5F3FF' }]}>
            <Ionicons name="sparkles" size={18} color="#7C3AED" />
          </View>
          <Text style={styles.actionBtnText}>AI Advisor</Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.actionBtn} onPress={() => onNavigateToTab('investments')}>
          <View style={[styles.actionIconBox, { backgroundColor: '#F0FDF4' }]}>
            <Ionicons name="trending-up" size={18} color="#16A34A" />
          </View>
          <Text style={styles.actionBtnText}>Portfolio</Text>
        </TouchableOpacity>
      </View>

      {/* 4. Category Breakdown */}
      <View style={styles.sectionCard}>
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Monthly Outflow Centers</Text>
          <Text style={styles.sectionSub}>{categories.length} categories</Text>
        </View>

        {categories.length === 0 ? (
          <Text style={styles.emptyText}>No expenses logged yet this month.</Text>
        ) : (
          categories.map((c, idx) => {
            const pct = totalExpenses > 0 ? Math.round((c.amount / totalExpenses) * 100) : 0;
            const barColors = ['#B87B20', '#C2410C', '#0D9488', '#4F46E5', '#DB2777'];
            const barColor = barColors[idx % barColors.length];

            return (
              <View key={c.category} style={styles.categoryItem}>
                <View style={styles.categoryInfo}>
                  <Text style={styles.categoryName}>{c.category}</Text>
                  <Text style={styles.categoryAmount}>
                    {formatINR(c.amount, isBalanceHidden)} ({pct}%)
                  </Text>
                </View>
                <View style={styles.progressTrack}>
                  <View style={[styles.progressBar, { width: `${pct}%`, backgroundColor: barColor }]} />
                </View>
              </View>
            );
          })
        )}
      </View>

      {/* 5. Recent Activity */}
      <View style={styles.sectionCard}>
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Recent Transactions</Text>
          <TouchableOpacity onPress={() => onNavigateToTab('transactions')}>
            <Text style={styles.seeAllText}>View all</Text>
          </TouchableOpacity>
        </View>

        {recentTransactions.length === 0 ? (
          <Text style={styles.emptyText}>No transactions available.</Text>
        ) : (
          recentTransactions.map(tx => (
            <View key={tx.id} style={styles.txRow}>
              <View style={styles.txLeft}>
                <View style={[
                  styles.txIconBox,
                  { backgroundColor: tx.type === 'income' ? '#DCFCE7' : '#FFE4E6' }
                ]}>
                  <Ionicons
                    name={tx.type === 'income' ? "arrow-up" : "arrow-down"}
                    size={16}
                    color={tx.type === 'income' ? "#16A34A" : "#E11D48"}
                  />
                </View>
                <View>
                  <Text style={styles.txLabel}>{tx.label}</Text>
                  <Text style={styles.txDate}>{formatDate(tx.date)}</Text>
                </View>
              </View>
              <Text style={[
                styles.txAmount,
                { color: tx.type === 'income' ? '#16A34A' : '#E11D48' }
              ]}>
                {tx.type === 'income' ? '+' : '-'} {formatINR(tx.amount, isBalanceHidden)}
              </Text>
            </View>
          ))
        )}
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FBF9F5',
  },
  content: {
    padding: 16,
    paddingBottom: 40,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 20,
    marginTop: 8,
  },
  greetingText: {
    fontSize: 12,
    color: '#8C857B',
    fontStyle: 'italic',
  },
  userNameText: {
    fontSize: 22,
    fontWeight: '800',
    color: '#1A1815',
    letterSpacing: -0.5,
  },
  iconBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#EBE6DE',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
  },
  balanceCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 22,
    borderWidth: 1,
    borderColor: '#E8E1D5',
    marginBottom: 16,
    shadowColor: '#1A1815',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.04,
    shadowRadius: 12,
    elevation: 3,
  },
  balanceHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  balanceLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#8C857B',
    letterSpacing: 0.8,
  },
  savingsRateBadge: {
    backgroundColor: '#FDF6EC',
    borderWidth: 1,
    borderColor: '#F3DFBE',
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 12,
  },
  savingsRateText: {
    color: '#B87B20',
    fontSize: 11,
    fontWeight: '700',
  },
  balanceAmount: {
    fontSize: 34,
    fontWeight: '800',
    color: '#1A1815',
    marginTop: 8,
    letterSpacing: -0.5,
  },
  divider: {
    height: 1,
    backgroundColor: '#F3EFEA',
    marginVertical: 16,
  },
  flowRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  flowItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  flowIndicator: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  flowLabel: {
    fontSize: 11,
    color: '#8C857B',
  },
  flowValue: {
    fontSize: 14,
    fontWeight: '700',
    marginTop: 2,
  },
  actionsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 16,
    gap: 10,
  },
  actionBtn: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#EBE6DE',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.03,
    shadowRadius: 6,
    elevation: 1,
  },
  actionIconBox: {
    width: 38,
    height: 38,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  actionBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#1A1815',
  },
  sectionCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 18,
    borderWidth: 1,
    borderColor: '#EBE6DE',
    marginBottom: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.03,
    shadowRadius: 8,
    elevation: 2,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#1A1815',
  },
  sectionSub: {
    fontSize: 11,
    color: '#8C857B',
  },
  seeAllText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#B87B20',
  },
  categoryItem: {
    marginBottom: 12,
  },
  categoryInfo: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 6,
  },
  categoryName: {
    fontSize: 12,
    color: '#1A1815',
    fontWeight: '600',
    textTransform: 'capitalize',
  },
  categoryAmount: {
    fontSize: 12,
    color: '#8C857B',
  },
  progressTrack: {
    height: 6,
    backgroundColor: '#F3EFEA',
    borderRadius: 3,
    overflow: 'hidden',
  },
  progressBar: {
    height: '100%',
    borderRadius: 3,
  },
  txRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F7F5F0',
  },
  txLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  txIconBox: {
    width: 34,
    height: 34,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  txLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: '#1A1815',
    textTransform: 'capitalize',
  },
  txDate: {
    fontSize: 11,
    color: '#8C857B',
    marginTop: 2,
  },
  txAmount: {
    fontSize: 13,
    fontWeight: '700',
  },
  emptyText: {
    color: '#8C857B',
    fontSize: 12,
    textAlign: 'center',
    paddingVertical: 16,
  },
});
