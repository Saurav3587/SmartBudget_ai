import React, { useState, useRef, useEffect } from 'react';
import { Sparkles, Send, Bot, User as UserIcon, CheckCircle2 } from 'lucide-react';
import type { AdvisorChatMessage, DashboardData } from '../types';
import { queryAIAdvisor } from '../services/api';

interface AdvisorViewProps {
  dashboardData: DashboardData | null;
}

export const AdvisorView: React.FC<AdvisorViewProps> = ({ dashboardData }) => {
  const [messages, setMessages] = useState<AdvisorChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      content: 'Welcome to **Kuberix AI Advisor**. I analyze your live ledger data to provide practical, high-impact strategies for saving, budgeting, and wealth creation.\n\nChoose an inquiry below or ask me any personal finance question!',
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      source: 'Kuberix Intelligence'
    }
  ]);
  const [inputText, setInputText] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isLoading]);

  const quickPrompts = [
    'How can I save ₹5,000 more this month?',
    'Break down my 50/30/20 budget allocation',
    'Calculate my emergency fund runway',
    'Analyze my highest expense category',
  ];

  const handleSend = async (textToSend?: string) => {
    const text = (textToSend || inputText).trim();
    if (!text || isLoading) return;

    const userMsg: AdvisorChatMessage = {
      id: `user-${Date.now()}`,
      role: 'user',
      content: text,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    setMessages(prev => [...prev, userMsg]);
    setInputText('');
    setIsLoading(true);

    try {
      const historyPayload = messages.map(m => ({
        role: m.role,
        content: m.content,
      }));

      const metricsContext = {
        total_income: dashboardData?.total_income || 0,
        total_expenses: dashboardData?.total_expenses || 0,
        net_savings: dashboardData?.savings || 0,
        categories: dashboardData?.expense_categories || [],
      };

      const res = await queryAIAdvisor(text, historyPayload, metricsContext);

      const aiMsg: AdvisorChatMessage = {
        id: `ai-${Date.now()}`,
        role: 'assistant',
        content: res.reply,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        source: res.source,
      };

      setMessages(prev => [...prev, aiMsg]);
    } catch {
      setMessages(prev => [
        ...prev,
        {
          id: `ai-err-${Date.now()}`,
          role: 'assistant',
          content: 'Unable to connect to the advisor right now. Please ensure your backend is reachable.',
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        }
      ]);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div style={{
      display: 'flex',
      flexDirection: 'column',
      height: 'calc(100vh - 80px)',
      padding: '1.5rem 2rem',
      maxWidth: '1000px',
      margin: '0 auto',
      width: '100%'
    }}>
      
      {/* Advisor Header Banner */}
      <div className="glass-panel" style={{
        padding: '1.25rem 1.5rem',
        marginBottom: '1rem',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        background: 'linear-gradient(135deg, rgba(99, 102, 241, 0.1), rgba(6, 182, 212, 0.05))',
        border: '1px solid rgba(99, 102, 241, 0.25)'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
          <div style={{
            width: '40px',
            height: '40px',
            borderRadius: '10px',
            background: 'linear-gradient(135deg, #6366f1, #06b6d4)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: 'white'
          }}>
            <Bot size={22} />
          </div>
          <div>
            <h2 style={{ fontSize: '1.1rem', fontWeight: 700 }}>Kuberix Wealth Advisor</h2>
            <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
              Live contextual intelligence connected to your financial ledger
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.75rem', color: '#34d399' }}>
          <CheckCircle2 size={14} />
          <span>Active Context Synced</span>
        </div>
      </div>

      {/* Messages Scroll Area */}
      <div className="glass-panel" style={{
        flex: 1,
        padding: '1.5rem',
        overflowY: 'auto',
        display: 'flex',
        flexDirection: 'column',
        gap: '1.25rem',
        marginBottom: '1rem'
      }}>
        {messages.map((msg) => {
          const isUser = msg.role === 'user';
          return (
            <div
              key={msg.id}
              style={{
                display: 'flex',
                gap: '0.85rem',
                alignSelf: isUser ? 'flex-end' : 'flex-start',
                maxWidth: '85%',
                flexDirection: isUser ? 'row-reverse' : 'row'
              }}
            >
              <div style={{
                width: '32px',
                height: '32px',
                borderRadius: '8px',
                background: isUser ? 'var(--accent-primary)' : 'rgba(255, 255, 255, 0.06)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'white',
                flexShrink: 0
              }}>
                {isUser ? <UserIcon size={16} /> : <Sparkles size={16} color="#818cf8" />}
              </div>

              <div style={{
                background: isUser ? 'linear-gradient(135deg, #4f46e5, #4338ca)' : 'rgba(15, 23, 42, 0.85)',
                border: isUser ? 'none' : '1px solid var(--border-subtle)',
                borderRadius: 'var(--radius-md)',
                padding: '1rem 1.25rem',
                color: '#f8fafc',
                fontSize: '0.9rem',
                lineHeight: 1.6,
                boxShadow: isUser ? '0 4px 15px rgba(79, 70, 229, 0.25)' : 'none'
              }}>
                <div style={{ whiteSpace: 'pre-line' }}>{msg.content}</div>
                <div style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginTop: '0.65rem',
                  fontSize: '0.7rem',
                  color: isUser ? 'rgba(255, 255, 255, 0.7)' : 'var(--text-muted)'
                }}>
                  {msg.source && (
                    <span className="badge badge-indigo" style={{ padding: '0.1rem 0.35rem', fontSize: '0.65rem' }}>
                      {msg.source}
                    </span>
                  )}
                  <span style={{ marginLeft: 'auto' }}>{msg.timestamp}</span>
                </div>
              </div>
            </div>
          );
        })}

        {isLoading && (
          <div style={{ display: 'flex', gap: '0.85rem', alignItems: 'center', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
            <div style={{
              width: '32px',
              height: '32px',
              borderRadius: '8px',
              background: 'rgba(255, 255, 255, 0.06)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}>
              <Sparkles size={16} color="#818cf8" />
            </div>
            <span>Analyzing ledger and crafting recommendations...</span>
          </div>
        )}

        <div ref={scrollRef} />
      </div>

      {/* Quick Prompts Suggestions */}
      <div style={{ display: 'flex', gap: '0.5rem', overflowX: 'auto', paddingBottom: '0.65rem' }}>
        {quickPrompts.map((prompt) => (
          <button
            key={prompt}
            onClick={() => handleSend(prompt)}
            disabled={isLoading}
            style={{
              background: 'rgba(255, 255, 255, 0.04)',
              border: '1px solid var(--border-subtle)',
              color: 'var(--text-secondary)',
              borderRadius: '99px',
              padding: '0.4rem 0.85rem',
              fontSize: '0.78rem',
              cursor: 'pointer',
              whiteSpace: 'nowrap',
              transition: 'all 0.15s ease'
            }}
            onMouseEnter={e => {
              e.currentTarget.style.borderColor = 'var(--accent-primary)';
              e.currentTarget.style.color = '#f8fafc';
            }}
            onMouseLeave={e => {
              e.currentTarget.style.borderColor = 'var(--border-subtle)';
              e.currentTarget.style.color = 'var(--text-secondary)';
            }}
          >
            {prompt}
          </button>
        ))}
      </div>

      {/* Input Form Bar */}
      <form
        onSubmit={e => {
          e.preventDefault();
          handleSend();
        }}
        style={{ display: 'flex', gap: '0.75rem' }}
      >
        <input
          type="text"
          placeholder="Ask Kuberix AI Advisor about savings, budgets, emergency runway..."
          value={inputText}
          onChange={e => setInputText(e.target.value)}
          disabled={isLoading}
          style={{ flex: 1, padding: '0.85rem 1.25rem', fontSize: '0.92rem' }}
        />
        <button
          type="submit"
          disabled={isLoading || !inputText.trim()}
          className="btn btn-primary"
          style={{ padding: '0.85rem 1.5rem' }}
        >
          <Send size={16} />
          <span>Ask</span>
        </button>
      </form>

    </div>
  );
};
