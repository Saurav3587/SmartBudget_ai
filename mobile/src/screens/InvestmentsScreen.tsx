import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { Holding, WatchlistItem } from '../types';
import { formatINR } from '../utils/format';

interface InvestmentsScreenProps {
  holdings: Holding[];
  watchlist: WatchlistItem[];
  isBalanceHidden: boolean;
  onAddHolding: (data: { asset_name: string; asset_symbol: string; quantity: number; average_buy_price: number }) => void;
}

export const InvestmentsScreen: React.FC<InvestmentsScreenProps> = ({
  holdings,
  watchlist,
  isBalanceHidden,
  onAddHolding,
}) => {
  const [showAdd, setShowAdd] = useState(false);
  const [name, setName] = useState('');
  const [symbol, setSymbol] = useState('');
  const [qty, setQty] = useState('');
  const [price, setPrice] = useState('');

  const totalInvested = holdings.reduce((sum, h) => sum + (h.quantity * h.average_buy_price), 0);

  const handleSubmit = () => {
    if (!name || !symbol || !qty || !price) return;
    onAddHolding({
      asset_name: name,
      asset_symbol: symbol.toUpperCase(),
      quantity: parseFloat(qty),
      average_buy_price: parseFloat(price),
    });
    setName('');
    setSymbol('');
    setQty('');
    setPrice('');
    setShowAdd(false);
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      {/* Portfolio Card */}
      <View style={styles.portfolioCard}>
        <View style={styles.cardHeader}>
          <Text style={styles.cardLabel}>TOTAL ASSET ALLOCATION</Text>
          <View style={styles.growthBadge}>
            <Text style={styles.growthText}>Active Assets</Text>
          </View>
        </View>

        <Text style={styles.totalValue}>
          {formatINR(totalInvested, isBalanceHidden)}
        </Text>

        <Text style={styles.subText}>
          Across {holdings.length} tracked positions
        </Text>
      </View>

      {/* Add Position Toggle */}
      <View style={styles.sectionRow}>
        <Text style={styles.sectionHeading}>Equity &amp; Mutual Funds</Text>
        <TouchableOpacity style={styles.actionToggle} onPress={() => setShowAdd(!showAdd)}>
          <Ionicons name={showAdd ? "close" : "add"} size={16} color="white" />
          <Text style={styles.actionToggleText}>{showAdd ? "Close" : "Add Position"}</Text>
        </TouchableOpacity>
      </View>

      {/* Add Form */}
      {showAdd && (
        <View style={styles.addForm}>
          <TextInput
            style={styles.formInput}
            placeholder="Asset Name (e.g. Reliance)"
            placeholderTextColor="#8C857B"
            value={name}
            onChangeText={setName}
          />
          <TextInput
            style={styles.formInput}
            placeholder="Ticker Symbol (e.g. RELIANCE.NS)"
            placeholderTextColor="#8C857B"
            value={symbol}
            onChangeText={setSymbol}
          />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <TextInput
              style={[styles.formInput, { flex: 1 }]}
              placeholder="Quantity"
              placeholderTextColor="#8C857B"
              keyboardType="numeric"
              value={qty}
              onChangeText={setQty}
            />
            <TextInput
              style={[styles.formInput, { flex: 1 }]}
              placeholder="Avg Price (₹)"
              placeholderTextColor="#8C857B"
              keyboardType="numeric"
              value={price}
              onChangeText={setPrice}
            />
          </View>
          <TouchableOpacity style={styles.saveBtn} onPress={handleSubmit}>
            <Text style={styles.saveBtnText}>Save Position</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Holdings List */}
      <View style={styles.listSection}>
        {holdings.length === 0 ? (
          <Text style={styles.emptyText}>No positions logged yet.</Text>
        ) : (
          holdings.map(h => {
            const holdingTotal = h.quantity * h.average_buy_price;
            return (
              <View key={h.id} style={styles.holdingCard}>
                <View style={styles.holdingLeft}>
                  <Text style={styles.holdingName}>{h.asset_name}</Text>
                  <View style={styles.symbolBadge}>
                    <Text style={styles.symbolText}>{h.asset_symbol}</Text>
                  </View>
                </View>

                <View style={styles.holdingRight}>
                  <Text style={styles.holdingValue}>{formatINR(holdingTotal, isBalanceHidden)}</Text>
                  <Text style={styles.holdingQty}>{h.quantity} shares @ {formatINR(h.average_buy_price, isBalanceHidden)}</Text>
                </View>
              </View>
            );
          })
        )}
      </View>

      {/* Watchlist Section */}
      <Text style={[styles.sectionHeading, { marginTop: 24, marginBottom: 12 }]}>Market Watchlist</Text>
      <View style={styles.watchlistGrid}>
        {watchlist.map(w => (
          <View key={w.id} style={styles.watchlistCard}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={styles.watchName}>{w.asset_name}</Text>
              <Text style={styles.watchType}>{w.asset_type}</Text>
            </View>
            {w.asset_symbol && (
              <Text style={styles.watchSymbol}>{w.asset_symbol}</Text>
            )}
          </View>
        ))}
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
  portfolioCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 22,
    borderWidth: 1,
    borderColor: '#E8E1D5',
    marginBottom: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.04,
    shadowRadius: 10,
    elevation: 3,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  cardLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#8C857B',
    letterSpacing: 0.8,
  },
  growthBadge: {
    backgroundColor: '#DCFCE7',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 12,
  },
  growthText: {
    color: '#16A34A',
    fontSize: 11,
    fontWeight: '700',
  },
  totalValue: {
    fontSize: 32,
    fontWeight: '800',
    color: '#16A34A',
    marginTop: 8,
  },
  subText: {
    fontSize: 12,
    color: '#8C857B',
    marginTop: 4,
  },
  sectionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  sectionHeading: {
    fontSize: 15,
    fontWeight: '700',
    color: '#1A1815',
  },
  actionToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#B87B20',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  actionToggleText: {
    color: 'white',
    fontSize: 11,
    fontWeight: '700',
  },
  addForm: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: '#EBE6DE',
    marginBottom: 16,
    gap: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.03,
    shadowRadius: 6,
    elevation: 2,
  },
  formInput: {
    backgroundColor: '#F7F5F0',
    borderRadius: 8,
    paddingHorizontal: 12,
    height: 40,
    color: '#1A1815',
    fontSize: 12,
    borderWidth: 1,
    borderColor: '#E8E1D5',
  },
  saveBtn: {
    backgroundColor: '#16A34A',
    borderRadius: 8,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveBtnText: {
    color: 'white',
    fontWeight: '700',
    fontSize: 12,
  },
  listSection: {
    gap: 10,
  },
  holdingCard: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#EBE6DE',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.03,
    shadowRadius: 6,
    elevation: 2,
  },
  holdingLeft: {
    gap: 4,
    flex: 1,
  },
  holdingName: {
    fontSize: 13,
    fontWeight: '700',
    color: '#1A1815',
  },
  symbolBadge: {
    backgroundColor: '#FDF6EC',
    borderWidth: 1,
    borderColor: '#F3DFBE',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    alignSelf: 'flex-start',
  },
  symbolText: {
    color: '#B87B20',
    fontSize: 10,
    fontWeight: '700',
  },
  holdingRight: {
    alignItems: 'flex-end',
    gap: 2,
  },
  holdingValue: {
    fontSize: 14,
    fontWeight: '700',
    color: '#16A34A',
  },
  holdingQty: {
    fontSize: 10,
    color: '#8C857B',
  },
  watchlistGrid: {
    gap: 10,
  },
  watchlistCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: '#EBE6DE',
  },
  watchName: {
    fontSize: 13,
    fontWeight: '600',
    color: '#1A1815',
  },
  watchType: {
    fontSize: 10,
    color: '#D97706',
    fontWeight: '700',
  },
  watchSymbol: {
    fontSize: 11,
    color: '#B87B20',
    marginTop: 4,
    fontWeight: '700',
  },
  emptyText: {
    color: '#8C857B',
    fontSize: 12,
    textAlign: 'center',
    paddingVertical: 16,
  },
});
