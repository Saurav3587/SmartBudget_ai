import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  TouchableOpacity,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { Income, Expense } from '../types';
import { formatINR, formatDate } from '../utils/format';

interface TransactionsScreenProps {
  incomes: Income[];
  expenses: Expense[];
  isBalanceHidden: boolean;
  onDeleteExpense: (id: number) => void;
  onOpenAddModal: () => void;
}

export const TransactionsScreen: React.FC<TransactionsScreenProps> = ({
  incomes,
  expenses,
  isBalanceHidden,
  onDeleteExpense,
  onOpenAddModal,
}) => {
  const [filterType, setFilterType] = useState<'all' | 'income' | 'expense'>('all');
  const [search, setSearch] = useState('');

  const unified = [
    ...incomes.map(i => ({ id: i.id, type: 'income' as const, category: i.source, desc: 'Direct Credit', amount: i.amount, date: i.created_at })),
    ...expenses.map(e => ({ id: e.id, type: 'expense' as const, category: e.category, desc: e.description || 'Discretionary Outflow', amount: e.amount, date: e.created_at })),
  ].sort((a, b) => new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime());

  const filtered = unified.filter(item => {
    if (filterType !== 'all' && item.type !== filterType) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return item.category.toLowerCase().includes(q) || item.desc.toLowerCase().includes(q);
    }
    return true;
  });

  return (
    <View style={styles.container}>
      {/* Search and Filters */}
      <View style={styles.searchContainer}>
        <View style={styles.searchBar}>
          <Ionicons name="search" size={16} color="#8C857B" style={{ marginRight: 8 }} />
          <TextInput
            style={styles.searchInput}
            placeholder="Search entries or categories..."
            placeholderTextColor="#8C857B"
            value={search}
            onChangeText={setSearch}
          />
        </View>

        <View style={styles.filterRow}>
          {(['all', 'income', 'expense'] as const).map(tab => (
            <TouchableOpacity
              key={tab}
              style={[styles.filterChip, filterType === tab && styles.filterChipActive]}
              onPress={() => setFilterType(tab)}
            >
              <Text style={[styles.filterChipText, filterType === tab && styles.filterChipTextActive]}>
                {tab === 'all' ? 'All Entries' : tab === 'income' ? 'Inflows' : 'Outflows'}
              </Text>
            </TouchableOpacity>
          ))}

          <TouchableOpacity style={styles.addBtn} onPress={onOpenAddModal}>
            <Ionicons name="add" size={18} color="white" />
          </TouchableOpacity>
        </View>
      </View>

      {/* Transactions List */}
      <ScrollView contentContainerStyle={styles.listContent}>
        {filtered.length === 0 ? (
          <View style={styles.emptyContainer}>
            <Ionicons name="receipt-outline" size={42} color="#D1C9BE" />
            <Text style={styles.emptyText}>No matching ledger entries found.</Text>
          </View>
        ) : (
          filtered.map(item => (
            <View key={`${item.type}-${item.id}`} style={styles.itemCard}>
              <View style={styles.itemLeft}>
                <View style={[
                  styles.iconBox,
                  { backgroundColor: item.type === 'income' ? '#DCFCE7' : '#FFE4E6' }
                ]}>
                  <Ionicons
                    name={item.type === 'income' ? "trending-up" : "cart-outline"}
                    size={16}
                    color={item.type === 'income' ? "#16A34A" : "#E11D48"}
                  />
                </View>

                <View style={{ flex: 1 }}>
                  <Text style={styles.itemCategory}>{item.category}</Text>
                  <Text style={styles.itemDesc} numberOfLines={1}>{item.desc}</Text>
                  <Text style={styles.itemDate}>{formatDate(item.date)}</Text>
                </View>
              </View>

              <View style={styles.itemRight}>
                <Text style={[
                  styles.itemAmount,
                  { color: item.type === 'income' ? '#16A34A' : '#E11D48' }
                ]}>
                  {item.type === 'income' ? '+' : '-'} {formatINR(item.amount, isBalanceHidden)}
                </Text>

                {item.type === 'expense' && (
                  <TouchableOpacity
                    onPress={() => onDeleteExpense(item.id)}
                    style={styles.deleteBtn}
                  >
                    <Ionicons name="trash-outline" size={15} color="#A8A29E" />
                  </TouchableOpacity>
                )}
              </View>
            </View>
          ))
        )}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FBF9F5',
  },
  searchContainer: {
    padding: 16,
    paddingBottom: 10,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#EBE6DE',
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F7F5F0',
    borderRadius: 12,
    paddingHorizontal: 12,
    height: 42,
    borderWidth: 1,
    borderColor: '#E8E1D5',
    marginBottom: 12,
  },
  searchInput: {
    flex: 1,
    color: '#1A1815',
    fontSize: 13,
  },
  filterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  filterChip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 99,
    backgroundColor: '#F3EFEA',
    borderWidth: 1,
    borderColor: '#EBE6DE',
  },
  filterChipActive: {
    backgroundColor: '#B87B20',
    borderColor: '#B87B20',
  },
  filterChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#8C857B',
  },
  filterChipTextActive: {
    color: 'white',
  },
  addBtn: {
    marginLeft: 'auto',
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: '#B87B20',
    alignItems: 'center',
    justifyContent: 'center',
  },
  listContent: {
    padding: 16,
    paddingBottom: 40,
  },
  itemCard: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#EBE6DE',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.03,
    shadowRadius: 6,
    elevation: 2,
  },
  itemLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
    marginRight: 10,
  },
  iconBox: {
    width: 38,
    height: 38,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemCategory: {
    fontSize: 14,
    fontWeight: '700',
    color: '#1A1815',
    textTransform: 'capitalize',
  },
  itemDesc: {
    fontSize: 11,
    color: '#8C857B',
    marginTop: 2,
  },
  itemDate: {
    fontSize: 10,
    color: '#A8A29E',
    marginTop: 2,
  },
  itemRight: {
    alignItems: 'flex-end',
    gap: 6,
  },
  itemAmount: {
    fontSize: 14,
    fontWeight: '700',
  },
  deleteBtn: {
    padding: 4,
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60,
    gap: 12,
  },
  emptyText: {
    color: '#8C857B',
    fontSize: 13,
  },
});
