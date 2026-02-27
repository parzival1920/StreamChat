import { getSupabase } from '../lib/supabase';

export interface Message {
  id: string;
  created_at: string;
  role: 'user' | 'assistant';
  content: string;
  conversation_id: string;
}

// Save message to database
export const saveMessage = async (
  role: 'user' | 'assistant',
  content: string,
  conversationId: string
): Promise<Message> => {
  const supabase = getSupabase();
  
  // Get current user
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('User not authenticated');

  const { data, error } = await supabase
    .from('messages')
    .insert([{
      role,
      content,
      conversation_id: conversationId,
      user_id: user.id
    }])
    .select()
    .single();

  if (error) {
    console.error('Error saving message:', error);
    throw new Error('Failed to save message');
  }

  return data;
};

// Load conversation history
export const loadConversation = async (conversationId: string): Promise<Message[]> => {
  const supabase = getSupabase();
  
  // Get current user
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('User not authenticated');

  const { data, error } = await supabase
    .from('messages')
    .select('*')
    .eq('conversation_id', conversationId)
    .eq('user_id', user.id) // Filter by user_id
    .order('created_at', { ascending: true });

  if (error) {
    console.error('Error loading conversation:', error);
    throw new Error('Failed to load conversation');
  }

  return data || [];
};

// Delete conversation
export const deleteConversation = async (conversationId: string): Promise<void> => {
  const supabase = getSupabase();
  
  // Get current user
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('User not authenticated');

  const { error } = await supabase
    .from('messages')
    .delete()
    .eq('conversation_id', conversationId)
    .eq('user_id', user.id); // Ensure user can only delete their own

  if (error) {
    console.error('Error deleting conversation:', error);
    throw new Error('Failed to delete conversation');
  }
};

// Load all unique conversations for the user
export const loadAllConversations = async (): Promise<{ conversation_id: string; last_message: string; created_at: string }[]> => {
  const supabase = getSupabase();
  
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('User not authenticated');

  // Fetch all messages for the user, ordered by created_at
  const { data, error } = await supabase
    .from('messages')
    .select('conversation_id, content, created_at')
    .eq('user_id', user.id)
    .order('created_at', { ascending: false });

  if (error) {
    console.error('Error loading conversations:', error);
    throw new Error('Failed to load conversations');
  }

  // Group by conversation_id and get the first (latest) message for each
  const conversationsMap = new Map<string, { conversation_id: string; last_message: string; created_at: string }>();
  
  data?.forEach(msg => {
    if (!conversationsMap.has(msg.conversation_id)) {
      conversationsMap.set(msg.conversation_id, {
        conversation_id: msg.conversation_id,
        last_message: msg.content,
        created_at: msg.created_at
      });
    }
  });

  return Array.from(conversationsMap.values());
};

// Generate new conversation ID
export const generateConversationId = (): string => {
  return crypto.randomUUID();
};
