export interface StreamOptions {
  conversationId: string;
  onChunk: (text: string) => void;
  onComplete: (fullText: string) => void;
  onError: (error: Error) => void;
}

const GEMINI_API_KEY = process.env.GEMINI_API_KEY || '';
const API_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3-flash-preview:streamGenerateContent';

export const streamChatResponse = async (
  userMessage: string,
  conversationHistory: Array<{ role: string; content: string }>,
  options: StreamOptions
): Promise<void> => {
  if (!GEMINI_API_KEY) {
    options.onError(new Error('Gemini API key not configured'));
    return;
  }

  try {
    const response = await fetch(`${API_ENDPOINT}?key=${GEMINI_API_KEY}&alt=sse`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        contents: [
          ...conversationHistory.map(msg => ({
            role: msg.role === 'user' ? 'user' : 'model',
            parts: [{ text: msg.content }]
          })),
          {
            role: 'user',
            parts: [{ text: userMessage }]
          }
        ],
        generationConfig: {
          temperature: 0.9,
          maxOutputTokens: 2048,
        }
      })
    });

    if (!response.ok) {
      throw new Error(`API error: ${response.status}`);
    }

    const reader = response.body?.getReader();
    const decoder = new TextDecoder();

    if (!reader) {
      throw new Error('No response body');
    }

    let fullText = '';

    while (true) {
      const { done, value } = await reader.read();
      
      if (done) break;

      const chunk = decoder.decode(value);
      const lines = chunk.split('\n');

      for (const line of lines) {
        if (line.startsWith('data: ')) {
          const jsonStr = line.slice(6);
          
          if (jsonStr === '[DONE]') continue;
          
          try {
            const data = JSON.parse(jsonStr);
            const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
            
            if (text) {
              fullText += text;
              options.onChunk(text);
            }
          } catch (e) {
            // Skip malformed JSON
            continue;
          }
        }
      }
    }

    options.onComplete(fullText);

  } catch (error) {
    console.error('Streaming error:', error);
    options.onError(error instanceof Error ? error : new Error('Streaming failed'));
  }
};
