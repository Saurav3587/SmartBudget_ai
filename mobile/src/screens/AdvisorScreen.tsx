import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { ChatMessage, DashboardData } from '../types';
import { askAdvisor } from '../services/api';

interface AdvisorScreenProps {
  dashboardData: DashboardData | null;
}

export const AdvisorScreen: React.FC<AdvisorScreenProps> = ({ dashboardData }) => {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      content: 'Hello! I am your SmartBudget AI Financial Mentor. I have your live balance and ledger context. Ask me how to save more, plan an emergency buffer, or evaluate your budget allocation!',
      timestamp: 'Now',
      source: 'SmartBudget AI'
    }
  ]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);

  const quickPrompts = [
    'How to save ₹5,000 more?',
    '50/30/20 Rule blueprint',
    'Emergency buffer calculation',
    'Evaluate top spending category',
  ];

  const handleSend = async (customText?: string) => {
    const text = (customText || input).trim();
    if (!text || loading) return;

    const userMsg: ChatMessage = {
      id: `usr-${Date.now()}`,
      role: 'user',
      content: text,
      timestamp: 'Now',
    };

    setMessages(prev => [...prev, userMsg]);
    setInput('');
    setLoading(true);

    try {
      const metrics = {
        total_income: dashboardData?.total_income || 0,
        total_expenses: dashboardData?.total_expenses || 0,
        net_savings: dashboardData?.savings || 0,
        categories: dashboardData?.expense_categories || [],
      };

      const res = await askAdvisor(text, metrics);

      const aiMsg: ChatMessage = {
        id: `ai-${Date.now()}`,
        role: 'assistant',
        content: res.reply,
        timestamp: 'Now',
        source: res.source,
      };

      setMessages(prev => [...prev, aiMsg]);
    } catch {
      setMessages(prev => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'assistant',
          content: 'Unable to reach advisor right now. Please ensure your backend is reachable.',
          timestamp: 'Now',
        }
      ]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      {/* Messages Scroll View */}
      <ScrollView contentContainerStyle={styles.scrollContent}>
        {messages.map(m => {
          const isUser = m.role === 'user';
          return (
            <View
              key={m.id}
              style={[
                styles.bubbleWrapper,
                isUser ? styles.userBubbleWrapper : styles.aiBubbleWrapper
              ]}
            >
              {!isUser && (
                <View style={styles.botAvatar}>
                  <Ionicons name="sparkles" size={14} color="#B87B20" />
                </View>
              )}

              <View
                style={[
                  styles.bubble,
                  isUser ? styles.userBubble : styles.aiBubble
                ]}
              >
                <Text style={[styles.bubbleText, isUser && styles.userBubbleText]}>
                  {m.content}
                </Text>
                {m.source && (
                  <Text style={[styles.sourceTag, isUser && { color: 'rgba(255,255,255,0.8)' }]}>{m.source}</Text>
                )}
              </View>
            </View>
          );
        })}

        {loading && (
          <View style={styles.loadingRow}>
            <ActivityIndicator size="small" color="#B87B20" />
            <Text style={styles.loadingText}>Synthesizing financial advice...</Text>
          </View>
        )}
      </ScrollView>

      {/* Quick Prompts */}
      <View style={styles.quickPromptContainer}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.quickScroll}>
          {quickPrompts.map(p => (
            <TouchableOpacity
              key={p}
              style={styles.promptChip}
              onPress={() => handleSend(p)}
              disabled={loading}
            >
              <Text style={styles.promptChipText}>{p}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>

      {/* Input Bar */}
      <View style={styles.inputBar}>
        <TextInput
          style={styles.input}
          placeholder="Ask SmartBudget AI about your finances..."
          placeholderTextColor="#8C857B"
          value={input}
          onChangeText={setInput}
          editable={!loading}
        />
        <TouchableOpacity
          style={[styles.sendBtn, (!input.trim() || loading) && styles.sendBtnDisabled]}
          onPress={() => handleSend()}
          disabled={!input.trim() || loading}
        >
          <Ionicons name="send" size={16} color="white" />
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FBF9F5',
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 20,
  },
  bubbleWrapper: {
    flexDirection: 'row',
    marginBottom: 14,
    maxWidth: '85%',
  },
  userBubbleWrapper: {
    alignSelf: 'flex-end',
    justifyContent: 'flex-end',
  },
  aiBubbleWrapper: {
    alignSelf: 'flex-start',
    gap: 8,
  },
  botAvatar: {
    width: 28,
    height: 28,
    borderRadius: 8,
    backgroundColor: '#FDF6EC',
    borderWidth: 1,
    borderColor: '#F3DFBE',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  bubble: {
    padding: 14,
    borderRadius: 16,
  },
  userBubble: {
    backgroundColor: '#B87B20',
    borderBottomRightRadius: 4,
    shadowColor: '#B87B20',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
    elevation: 2,
  },
  aiBubble: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#EBE6DE',
    borderBottomLeftRadius: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.03,
    shadowRadius: 6,
    elevation: 2,
  },
  bubbleText: {
    fontSize: 13,
    color: '#1A1815',
    lineHeight: 19,
  },
  userBubbleText: {
    color: 'white',
  },
  sourceTag: {
    fontSize: 9,
    color: '#B87B20',
    marginTop: 6,
    fontWeight: '700',
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 8,
  },
  loadingText: {
    fontSize: 11,
    color: '#8C857B',
  },
  quickPromptContainer: {
    paddingVertical: 10,
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#EBE6DE',
  },
  quickScroll: {
    paddingHorizontal: 16,
    gap: 8,
  },
  promptChip: {
    backgroundColor: '#F3EFEA',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 99,
    borderWidth: 1,
    borderColor: '#E8E1D5',
  },
  promptChipText: {
    fontSize: 11,
    color: '#1A1815',
    fontWeight: '600',
  },
  inputBar: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    paddingBottom: Platform.OS === 'ios' ? 24 : 12,
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#EBE6DE',
    gap: 10,
  },
  input: {
    flex: 1,
    backgroundColor: '#F7F5F0',
    borderRadius: 20,
    paddingHorizontal: 16,
    height: 42,
    color: '#1A1815',
    fontSize: 13,
    borderWidth: 1,
    borderColor: '#E8E1D5',
  },
  sendBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#B87B20',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendBtnDisabled: {
    backgroundColor: '#D1C9BE',
  },
});
