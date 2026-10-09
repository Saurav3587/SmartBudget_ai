import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  TextInput,
  ScrollView,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';

interface TransactionModalProps {
  visible: boolean;
  onClose: () => void;
  onAddIncome: (data: { amount: number; source: string }) => void;
  onAddExpense: (data: { amount: number; category: string; description?: string }) => void;
}

export const TransactionModal: React.FC<TransactionModalProps> = ({
  visible,
  onClose,
  onAddIncome,
  onAddExpense,
}) => {
  const [type, setType] = useState<'expense' | 'income'>('expense');
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState('food');
  const [source, setSource] = useState('Primary Salary');
  const [description, setDescription] = useState('');

  const categories = [
    { id: 'food', label: 'Food & Dining' },
    { id: 'shopping', label: 'Shopping' },
    { id: 'bills', label: 'Bills & Utilities' },
    { id: 'travel', label: 'Commute' },
    { id: 'entertainment', label: 'Entertainment' },
    { id: 'health', label: 'Healthcare' },
    { id: 'other', label: 'Other' },
  ];

  const handleSubmit = () => {
    const val = parseFloat(amount);
    if (isNaN(val) || val <= 0) return;

    if (type === 'income') {
      onAddIncome({ amount: val, source: source.trim() || 'Salary' });
    } else {
      onAddExpense({ amount: val, category, description: description.trim() || undefined });
    }

    setAmount('');
    setDescription('');
    onClose();
  };

  return (
    <Modal visible={visible} transparent animationType="slide">
      <View style={styles.overlay}>
        <View style={styles.modalSheet}>
          {/* Header */}
          <View style={styles.header}>
            <Text style={styles.title}>New Ledger Entry</Text>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <Ionicons name="close" size={20} color="#8C857B" />
            </TouchableOpacity>
          </View>

          {/* Type Toggle */}
          <View style={styles.toggleRow}>
            <TouchableOpacity
              style={[styles.toggleBtn, type === 'expense' && { backgroundColor: '#E11D48' }]}
              onPress={() => setType('expense')}
            >
              <Text style={[styles.toggleBtnText, type === 'expense' ? { color: 'white' } : { color: '#8C857B' }]}>
                Outflow (Expense)
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.toggleBtn, type === 'income' && { backgroundColor: '#16A34A' }]}
              onPress={() => setType('income')}
            >
              <Text style={[styles.toggleBtnText, type === 'income' ? { color: 'white' } : { color: '#8C857B' }]}>
                Inflow (Income)
              </Text>
            </TouchableOpacity>
          </View>

          {/* Amount Input */}
          <Text style={styles.label}>AMOUNT (₹)</Text>
          <TextInput
            style={styles.amountInput}
            placeholder="0.00"
            placeholderTextColor="#8C857B"
            keyboardType="numeric"
            value={amount}
            onChangeText={setAmount}
            autoFocus
          />

          {type === 'expense' ? (
            <>
              <Text style={styles.label}>CATEGORY</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.catScroll}>
                {categories.map(c => (
                  <TouchableOpacity
                    key={c.id}
                    style={[styles.catChip, category === c.id && styles.catChipActive]}
                    onPress={() => setCategory(c.id)}
                  >
                    <Text style={[styles.catChipText, category === c.id && styles.catChipTextActive]}>
                      {c.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              <Text style={styles.label}>NOTE / DESCRIPTION</Text>
              <TextInput
                style={styles.input}
                placeholder="e.g. Weekly Groceries"
                placeholderTextColor="#8C857B"
                value={description}
                onChangeText={setDescription}
              />
            </>
          ) : (
            <>
              <Text style={styles.label}>INFLOW SOURCE</Text>
              <TextInput
                style={styles.input}
                placeholder="e.g. Salary, Dividend, Bonus"
                placeholderTextColor="#8C857B"
                value={source}
                onChangeText={setSource}
              />
            </>
          )}

          <TouchableOpacity
            style={[styles.submitBtn, { backgroundColor: type === 'income' ? '#16A34A' : '#E11D48' }]}
            onPress={handleSubmit}
          >
            <Text style={styles.submitBtnText}>Confirm Entry</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.4)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 22,
    paddingBottom: 36,
    borderTopWidth: 1,
    borderTopColor: '#EBE6DE',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.1,
    shadowRadius: 12,
    elevation: 10,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  title: {
    fontSize: 18,
    fontWeight: '800',
    color: '#1A1815',
  },
  closeBtn: {
    padding: 4,
  },
  toggleRow: {
    flexDirection: 'row',
    backgroundColor: '#F3EFEA',
    borderRadius: 12,
    padding: 4,
    marginBottom: 16,
  },
  toggleBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: 'center',
  },
  toggleBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  label: {
    fontSize: 10,
    fontWeight: '700',
    color: '#8C857B',
    marginBottom: 6,
    marginTop: 8,
    letterSpacing: 0.5,
  },
  amountInput: {
    backgroundColor: '#F7F5F0',
    borderRadius: 12,
    paddingHorizontal: 16,
    height: 52,
    color: '#1A1815',
    fontSize: 22,
    fontWeight: '800',
    borderWidth: 1,
    borderColor: '#E8E1D5',
    marginBottom: 8,
  },
  catScroll: {
    marginBottom: 12,
  },
  catChip: {
    backgroundColor: '#F3EFEA',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    marginRight: 8,
    borderWidth: 1,
    borderColor: '#E8E1D5',
  },
  catChipActive: {
    backgroundColor: '#B87B20',
    borderColor: '#B87B20',
  },
  catChipText: {
    fontSize: 11,
    color: '#8C857B',
    fontWeight: '600',
  },
  catChipTextActive: {
    color: 'white',
  },
  input: {
    backgroundColor: '#F7F5F0',
    borderRadius: 12,
    paddingHorizontal: 16,
    height: 44,
    color: '#1A1815',
    fontSize: 13,
    borderWidth: 1,
    borderColor: '#E8E1D5',
    marginBottom: 16,
  },
  submitBtn: {
    borderRadius: 12,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
  },
  submitBtnText: {
    color: 'white',
    fontSize: 14,
    fontWeight: '800',
  },
});
