import { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Send, Plus, Trash2, AlertCircle, Loader2, LogOut, User, MessageSquare, Menu, X, ChevronLeft } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import { Message } from './services/chatService';
import * as chatService from './services/chatService';
import { streamChatResponse } from './services/streamService';
import { getSupabase } from './lib/supabase';
import Auth from './components/Auth';

interface ConversationItem {
  conversation_id: string;
  last_message: string;
  created_at: string;
}

function MessageBubble({ message }: { message: Message }) {
  const isUser = message.role === 'user';

  return (
    <motion.div 
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className={`flex items-start gap-3 ${isUser ? 'flex-row-reverse' : ''}`}
    >
      {/* Avatar */}
      <div className={`
        w-8 h-8 rounded-full flex items-center justify-center text-[10px] font-bold shrink-0
        ${isUser 
          ? 'bg-[#2E5CFF] text-white' 
          : 'bg-[#2E5CFF]/20 text-[#2E5CFF]'
        }
      `}>
        {isUser ? 'YOU' : 'AI'}
      </div>

      {/* Message Content */}
      <div className={`
        flex-1 max-w-[85%] p-4 border rounded-2xl
        ${isUser
          ? 'bg-[#2E5CFF] border-[#2E5CFF] text-white rounded-tr-none'
          : 'bg-[#141414] border-[#2A2A2A] text-[#FAFAFA] rounded-tl-none'
        }
      `}>
        <div className="markdown-body">
          <ReactMarkdown>{message.content}</ReactMarkdown>
        </div>
        
        {/* Timestamp */}
        <p className={`text-[10px] mt-2 ${isUser ? 'text-white/60' : 'text-[#4A4A4A]'} font-mono uppercase tracking-wider`}>
          {new Date(message.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
        </p>
      </div>
    </motion.div>
  );
}

export default function App() {
  // Auth state
  const [session, setSession] = useState<any>(null);
  const [authLoading, setAuthLoading] = useState(true);

  // Conversation state
  const [conversationId, setConversationId] = useState<string>('');
  const [messages, setMessages] = useState<Message[]>([]);
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  
  // Input state
  const [input, setInput] = useState('');
  
  // Streaming state
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  
  // UI state
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  
  // Refs
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Auth listener
  useEffect(() => {
    const supabase = getSupabase();
    
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      setAuthLoading(false);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
    });

    return () => subscription.unsubscribe();
  }, []);

  // Initialize conversation and load sidebar
  useEffect(() => {
    if (!session) return;

    const initApp = async () => {
      try {
        await refreshConversations();
        
        const savedConvId = localStorage.getItem(`currentConversationId_${session.user.id}`);
        
        if (savedConvId) {
          setConversationId(savedConvId);
          await loadMessages(savedConvId);
        } else {
          handleNewChat();
        }
      } catch (err) {
        console.error('Init error:', err);
        setError(err instanceof Error ? err.message : 'Failed to initialize chat');
      } finally {
        setLoading(false);
      }
    };

    initApp();
  }, [session]);

  // Auto-scroll to bottom
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streamingText, isStreaming]);

  const refreshConversations = async () => {
    try {
      const convs = await chatService.loadAllConversations();
      setConversations(convs);
    } catch (err) {
      console.error('Error refreshing conversations:', err);
    }
  };

  const loadMessages = async (convId: string) => {
    try {
      const msgs = await chatService.loadConversation(convId);
      setMessages(msgs);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load conversation history');
      console.error(err);
    }
  };

  const handleSwitchConversation = async (id: string) => {
    if (isStreaming) return;
    setConversationId(id);
    localStorage.setItem(`currentConversationId_${session.user.id}`, id);
    await loadMessages(id);
    // On mobile, close sidebar after selection
    if (window.innerWidth < 768) {
      setIsSidebarOpen(false);
    }
  };

  const handleSend = async () => {
    if (!input.trim() || isStreaming) return;

    const userMessage = input.trim();
    setInput('');
    setError('');

    try {
      // Save user message
      const savedUserMsg = await chatService.saveMessage('user', userMessage, conversationId);
      setMessages(prev => [...prev, savedUserMsg]);
      
      // Refresh sidebar to show latest message preview
      refreshConversations();

      // Start streaming AI response
      setIsStreaming(true);
      setStreamingText('');

      await streamChatResponse(
        userMessage,
        messages.map(m => ({ role: m.role, content: m.content })),
        {
          conversationId,
          onChunk: (text) => {
            setStreamingText(prev => prev + text);
          },
          onComplete: async (fullText) => {
            try {
              const savedAiMsg = await chatService.saveMessage('assistant', fullText, conversationId);
              setMessages(prev => [...prev, savedAiMsg]);
              refreshConversations();
            } catch (err) {
              console.error('Error saving AI response:', err);
              setError('Response received but failed to save to history');
            } finally {
              setIsStreaming(false);
              setStreamingText('');
            }
          },
          onError: (err) => {
            setError(err.message);
            setIsStreaming(false);
            setStreamingText('');
          }
        }
      );

    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send message');
      console.error(err);
      setIsStreaming(false);
    }
  };

  const handleNewChat = () => {
    if (!session) return;
    const newConvId = chatService.generateConversationId();
    setConversationId(newConvId);
    setMessages([]);
    localStorage.setItem(`currentConversationId_${session.user.id}`, newConvId);
    setError('');
    if (window.innerWidth < 768) {
      setIsSidebarOpen(false);
    }
  };

  const handleClearHistory = async () => {
    if (!confirm('Clear all messages in this conversation?')) return;

    try {
      await chatService.deleteConversation(conversationId);
      setMessages([]);
      setError('');
      refreshConversations();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to clear history');
      console.error(err);
    }
  };

  const handleDeleteConversation = async (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    if (!confirm('Delete this conversation? This cannot be undone.')) return;

    try {
      await chatService.deleteConversation(id);
      await refreshConversations();
      if (conversationId === id) {
        handleNewChat();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete conversation');
      console.error(err);
    }
  };

  const handleLogout = async () => {
    const supabase = getSupabase();
    await supabase.auth.signOut();
    setMessages([]);
    setConversationId('');
    setConversations([]);
  };

  if (authLoading) {
    return (
      <div className="min-h-screen bg-[#0A0A0A] flex items-center justify-center">
        <Loader2 className="w-8 h-8 text-[#2E5CFF] animate-spin" />
      </div>
    );
  }

  if (!session) {
    return <Auth onSuccess={() => {}} />;
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-[#0A0A0A] flex items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <Loader2 className="w-8 h-8 text-[#2E5CFF] animate-spin" />
          <p className="text-[#A0A0A0] text-sm font-mono tracking-widest uppercase">Initializing StreamChat</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0A0A0A] flex overflow-hidden">
      {/* Sidebar */}
      <AnimatePresence mode="wait">
        {isSidebarOpen && (
          <motion.aside
            initial={{ x: -300, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: -300, opacity: 0 }}
            transition={{ type: 'spring', damping: 25, stiffness: 200 }}
            className="fixed md:relative z-30 w-[280px] h-full bg-[#0D0D0D] border-r border-[#1A1A1A] flex flex-col"
          >
            <div className="p-4 border-b border-[#1A1A1A] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-2 h-2 bg-[#2E5CFF] rounded-full" />
                <span className="font-serif italic text-lg font-bold text-[#FAFAFA]">History</span>
              </div>
              <button 
                onClick={() => setIsSidebarOpen(false)}
                className="md:hidden p-2 text-[#4A4A4A] hover:text-[#FAFAFA]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4">
              <button
                onClick={handleNewChat}
                className="w-full py-3 px-4 bg-[#1A1A1A] border border-[#2A2A2A] text-[#FAFAFA] rounded-xl flex items-center justify-center gap-2 hover:bg-[#2A2A2A] transition-all group"
              >
                <Plus className="w-4 h-4 text-[#2E5CFF] group-hover:scale-110 transition-transform" />
                <span className="text-xs font-bold uppercase tracking-widest">New Chat</span>
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-2 space-y-1 scrollbar-hide">
              {conversations.length === 0 ? (
                <div className="p-8 text-center">
                  <MessageSquare className="w-8 h-8 text-[#1A1A1A] mx-auto mb-2" />
                  <p className="text-[10px] text-[#4A4A4A] uppercase tracking-widest">No conversations yet</p>
                </div>
              ) : (
                conversations.map((conv) => (
                  <div
                    key={conv.conversation_id}
                    onClick={() => handleSwitchConversation(conv.conversation_id)}
                    className={`
                      w-full p-3 rounded-xl flex flex-col items-start gap-1 transition-all group relative cursor-pointer
                      ${conversationId === conv.conversation_id 
                        ? 'bg-[#1A1A1A] border border-[#2A2A2A]' 
                        : 'hover:bg-[#141414] border border-transparent'
                      }
                    `}
                  >
                    <div className="flex items-center justify-between w-full">
                      <span className="text-[10px] font-mono text-[#4A4A4A] uppercase tracking-wider">
                        {new Date(conv.created_at).toLocaleDateString([], { month: 'short', day: 'numeric' })}
                      </span>
                      <button
                        onClick={(e) => handleDeleteConversation(e, conv.conversation_id)}
                        className="opacity-0 group-hover:opacity-100 p-1 text-[#4A4A4A] hover:text-red-500 transition-all"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <p className="text-xs text-[#A0A0A0] text-left line-clamp-2 leading-relaxed">
                      {conv.last_message || 'Empty conversation'}
                    </p>
                    {conversationId === conv.conversation_id && (
                      <div className="absolute left-0 top-1/2 -translate-y-1/2 w-1 h-6 bg-[#2E5CFF] rounded-r-full" />
                    )}
                  </div>
                ))
              )}
            </div>

            <div className="p-4 border-t border-[#1A1A1A] mt-auto">
              <div className="flex items-center gap-3 p-2 bg-[#141414] rounded-xl border border-[#2A2A2A]">
                <div className="w-8 h-8 rounded-full bg-[#2E5CFF]/10 flex items-center justify-center">
                  <User className="w-4 h-4 text-[#2E5CFF]" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-[10px] text-[#FAFAFA] font-mono truncate">{session.user.email}</p>
                </div>
                <button 
                  onClick={handleLogout}
                  className="p-2 text-[#4A4A4A] hover:text-red-500 transition-all"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            </div>
          </motion.aside>
        )}
      </AnimatePresence>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0 relative">
        {/* Mobile Sidebar Toggle Overlay */}
        {isSidebarOpen && (
          <div 
            className="md:hidden fixed inset-0 bg-black/60 z-20 backdrop-blur-sm"
            onClick={() => setIsSidebarOpen(false)}
          />
        )}

        {/* Header */}
        <header className="border-b border-[#1A1A1A] bg-[#0A0A0A]/80 backdrop-blur-md sticky top-0 z-10">
          <div className="max-w-4xl mx-auto px-4 md:px-6 py-4 flex items-center justify-between">
            <div className="flex items-center gap-3">
              {!isSidebarOpen && (
                <button 
                  onClick={() => setIsSidebarOpen(true)}
                  className="p-2 -ml-2 text-[#A0A0A0] hover:text-[#FAFAFA] transition-all"
                >
                  <Menu className="w-5 h-5" />
                </button>
              )}
              <div className="flex items-center gap-2">
                <div className="w-2 h-2 bg-[#2E5CFF] rounded-full animate-pulse" />
                <h1 className="font-serif italic text-2xl font-bold text-[#FAFAFA]">StreamChat</h1>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={handleNewChat}
                className="hidden sm:flex items-center gap-2 px-3 py-1.5 bg-[#1A1A1A] border border-[#2A2A2A] text-[#A0A0A0] hover:text-[#FAFAFA] rounded-lg transition-all text-[10px] font-bold uppercase tracking-widest"
              >
                <Plus className="w-3.5 h-3.5" />
                New
              </button>
              <button
                onClick={handleClearHistory}
                className="p-2 text-[#A0A0A0] hover:text-red-500 hover:bg-red-500/10 rounded-lg transition-all"
                title="Clear Current Chat"
              >
                <Trash2 className="w-5 h-5" />
              </button>
            </div>
          </div>
        </header>

        {/* Main Chat Area */}
        <main className="flex-1 max-w-4xl w-full mx-auto flex flex-col min-h-0">
          <div className="flex-1 overflow-y-auto px-4 md:px-6 py-8 space-y-8 scrollbar-hide">
            <AnimatePresence mode="popLayout">
              {messages.length === 0 && !isStreaming && (
                <motion.div 
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  className="h-full flex flex-col items-center justify-center text-center space-y-4 py-20"
                >
                  <div className="w-16 h-16 bg-[#1A1A1A] border border-[#2A2A2A] rounded-3xl flex items-center justify-center mb-4">
                    <Send className="w-6 h-6 text-[#4A4A4A]" />
                  </div>
                  <h2 className="text-xl font-medium text-[#FAFAFA]">How can I help you, {session.user.email?.split('@')[0]}?</h2>
                  <p className="text-[#4A4A4A] text-sm max-w-xs">
                    Start a private conversation. Your messages are secured and only visible to you.
                  </p>
                </motion.div>
              )}

              {messages.map((message) => (
                <MessageBubble key={message.id} message={message} />
              ))}
              
              {/* Streaming Indicator */}
              {isStreaming && (
                <motion.div 
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="flex items-start gap-3"
                >
                  <div className="w-8 h-8 rounded-full bg-[#2E5CFF]/20 flex items-center justify-center text-[10px] font-bold text-[#2E5CFF] shrink-0">
                    AI
                  </div>
                  <div className="flex-1 bg-[#141414] border border-[#2A2A2A] p-4 rounded-2xl rounded-tl-none">
                    <div className="markdown-body">
                      <ReactMarkdown>{streamingText}</ReactMarkdown>
                      <span className="inline-block w-1.5 h-4 bg-[#2E5CFF] ml-1 animate-pulse align-middle" />
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
            <div ref={messagesEndRef} />
          </div>

          {/* Error Message */}
          {error && (
            <div className="px-6 py-2">
              <div className="bg-red-500/10 border border-red-500/20 text-red-500 px-4 py-2 rounded-lg flex items-center gap-2 text-sm">
                <AlertCircle className="w-4 h-4" />
                {error}
              </div>
            </div>
          )}

          {/* Input Area */}
          <div className="p-4 md:p-6 bg-gradient-to-t from-[#0A0A0A] via-[#0A0A0A] to-transparent">
            <div className="relative group">
              <textarea
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSend();
                  }
                }}
                placeholder="Message StreamChat..."
                disabled={isStreaming}
                rows={1}
                className="w-full px-6 py-4 bg-[#141414] border border-[#2A2A2A] text-[#FAFAFA] placeholder-[#4A4A4A] rounded-2xl focus:outline-none focus:border-[#2E5CFF] focus:ring-1 focus:ring-[#2E5CFF]/20 transition-all resize-none disabled:opacity-50 pr-16"
              />
              
              <button
                onClick={handleSend}
                disabled={!input.trim() || isStreaming}
                className={`
                  absolute right-3 top-1/2 -translate-y-1/2 p-2 rounded-xl transition-all
                  ${!input.trim() || isStreaming
                    ? 'text-[#2A2A2A] cursor-not-allowed'
                    : 'text-[#2E5CFF] hover:bg-[#2E5CFF]/10'
                  }
                `}
              >
                <Send className="w-5 h-5" />
              </button>
            </div>
            <p className="text-center text-[10px] text-[#4A4A4A] mt-3 uppercase tracking-[0.2em]">
              Powered by Gemini 3 Flash
            </p>
          </div>
        </main>
      </div>
    </div>
  );
}
