import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  Box,
  Paper,
  Typography,
  TextField,
  IconButton,
  CircularProgress,
  Chip,
  Alert,
  Card,
  CardContent,
  Button,
  ButtonGroup,
  Divider
} from '@mui/material';
import SendIcon from '@mui/icons-material/Send';
import SmartToyIcon from '@mui/icons-material/SmartToy';
import PersonIcon from '@mui/icons-material/Person';
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome';
import FitnessCenterIcon from '@mui/icons-material/FitnessCenter';
import RestaurantIcon from '@mui/icons-material/Restaurant';
import LightbulbIcon from '@mui/icons-material/Lightbulb';
import { sendCoachMessage, getAISuggestion } from '../services/coachService';

function readLocalTodayHints() {
  try {
    const raw = localStorage.getItem('fitnessTrackerData');
    if (!raw) return {};
    const d = JSON.parse(raw);
    const today = {};
    if (d.caloriesToday !== undefined && d.caloriesToday !== '') {
      today.calories = String(d.caloriesToday);
    }
    if (d.workoutsThisWeek !== undefined && d.workoutsThisWeek !== '') {
      today.workout = `~${d.workoutsThisWeek} workouts logged this week (from dashboard)`;
    }
    return today;
  } catch {
    return {};
  }
}

const CoachPage = () => {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [bootLoading, setBootLoading] = useState(true);
  const [error, setError] = useState(null);
  const [lastSource, setLastSource] = useState(null);
  const [suggestion, setSuggestion] = useState(null);
  const [suggestionLoading, setSuggestionLoading] = useState(false);
  const bottomRef = useRef(null);

  const scrollToBottom = () => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  const pushAssistant = useCallback((text, source) => {
    setMessages((m) => [...m, { role: 'assistant', text, source }]);
  }, []);

  const runCoach = useCallback(async (userText) => {
    setLoading(true);
    setError(null);
    try {
      const today = readLocalTodayHints();
      const data = await sendCoachMessage(userText, today);
      setLastSource(data.source);
      pushAssistant(data.reply, data.source);
    } catch (e) {
      setError(e.response?.data?.message || e.message || 'Could not reach coach');
    } finally {
      setLoading(false);
    }
  }, [pushAssistant]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const today = readLocalTodayHints();
        const data = await sendCoachMessage('', today);
        if (!cancelled) {
          setLastSource(data.source);
          setMessages([{ role: 'assistant', text: data.reply, source: data.source }]);
        }
      } catch (e) {
        if (!cancelled) {
          setError(e.response?.data?.message || e.message || 'Could not load coach');
        }
      } finally {
        if (!cancelled) setBootLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSend = async (e) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || loading) return;

    setMessages((m) => [...m, { role: 'user', text: trimmed }]);
    setInput('');
    await runCoach(trimmed);
  };

  const handleSuggest = async (type) => {
    setSuggestionLoading(true);
    setSuggestion(null);
    try {
      const data = await getAISuggestion(type);
      setSuggestion({ text: data.suggestion, type, source: data.source });
    } catch (e) {
      setSuggestion({ text: 'Could not load suggestion. Try again.', type, source: 'error' });
    } finally {
      setSuggestionLoading(false);
    }
  };

  return (
    <Box sx={{ maxWidth: 720, mx: 'auto', pb: 4 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 2 }}>
        <SmartToyIcon color="primary" sx={{ fontSize: 36 }} />
        <Box>
          <Typography variant="h4" fontWeight={700}>
            AI Fitness Coach
          </Typography>
          <Typography variant="body2" color="text.secondary">
            Short, friendly tips based on your profile &amp; logged workouts/meals
          </Typography>
        </Box>
      </Box>

      {lastSource && (
        <Chip
          size="small"
          label={
            lastSource === 'gemini'
              ? '✨ Powered by Google Gemini'
              : lastSource === 'openrouter'
                ? 'Powered by OpenRouter (DeepSeek)'
                : lastSource === 'openai'
                  ? 'Powered by OpenAI'
                  : 'Smart tips (add GEMINI_API_KEY in backend .env for Gemini AI)'
          }
          color={lastSource === 'fallback' ? 'default' : 'primary'}
          sx={{ mb: 2 }}
        />
      )}

      {/* Gemini AI Quick Suggestions */}
      <Card variant="outlined" sx={{ mb: 2, borderRadius: 2 }}>
        <CardContent sx={{ pb: '12px !important' }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1.5 }}>
            <AutoAwesomeIcon color="secondary" fontSize="small" />
            <Typography variant="subtitle2" fontWeight={600}>
              AI Quick Suggestions
            </Typography>
          </Box>
          <ButtonGroup size="small" variant="outlined" sx={{ mb: suggestion ? 1.5 : 0 }}>
            <Button
              startIcon={<FitnessCenterIcon />}
              onClick={() => handleSuggest('workout')}
              disabled={suggestionLoading}
            >
              Workout
            </Button>
            <Button
              startIcon={<RestaurantIcon />}
              onClick={() => handleSuggest('meal')}
              disabled={suggestionLoading}
            >
              Meal
            </Button>
            <Button
              startIcon={<LightbulbIcon />}
              onClick={() => handleSuggest('tip')}
              disabled={suggestionLoading}
            >
              Tip
            </Button>
          </ButtonGroup>
          {suggestionLoading && <CircularProgress size={20} sx={{ ml: 1 }} />}
          {suggestion && !suggestionLoading && (
            <>
              <Divider sx={{ my: 1 }} />
              <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', lineHeight: 1.7 }}>
                {suggestion.text}
              </Typography>
              <Chip
                size="small"
                label={suggestion.source === 'gemini' ? '✨ Gemini' : suggestion.source}
                color={suggestion.source === 'gemini' ? 'secondary' : 'default'}
                sx={{ mt: 1 }}
              />
            </>
          )}
        </CardContent>
      </Card>

      {error && (
        <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(null)}>
          {error}
        </Alert>
      )}

      <Paper
        elevation={0}
        sx={{
          border: '1px solid',
          borderColor: 'divider',
          borderRadius: 3,
          minHeight: 420,
          maxHeight: 'calc(100vh - 280px)',
          overflow: 'auto',
          p: 2,
          mb: 2,
          bgcolor: 'grey.50'
        }}
      >
        {bootLoading ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}>
            <CircularProgress />
          </Box>
        ) : (
          messages.map((msg, i) => (
            <Box
              key={i}
              sx={{
                display: 'flex',
                justifyContent: msg.role === 'user' ? 'flex-end' : 'flex-start',
                mb: 1.5
              }}
            >
              <Card
                variant="outlined"
                sx={{
                  maxWidth: '85%',
                  borderRadius: 2,
                  bgcolor: msg.role === 'user' ? 'primary.main' : 'background.paper',
                  color: msg.role === 'user' ? 'primary.contrastText' : 'text.primary',
                  borderColor: msg.role === 'user' ? 'primary.main' : 'divider'
                }}
              >
                <CardContent sx={{ py: 1.25, px: 2, '&:last-child': { pb: 1.25 } }}>
                  <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1 }}>
                    {msg.role === 'assistant' ? (
                      <SmartToyIcon sx={{ fontSize: 20, mt: 0.25, opacity: 0.8 }} />
                    ) : (
                      <PersonIcon sx={{ fontSize: 20, mt: 0.25, opacity: 0.9 }} />
                    )}
                    <Typography
                      component="div"
                      variant="body2"
                      sx={{
                        whiteSpace: 'pre-wrap',
                        lineHeight: 1.6
                      }}
                    >
                      {msg.text}
                    </Typography>
                  </Box>
                </CardContent>
              </Card>
            </Box>
          ))
        )}
        {loading && (
          <Box sx={{ display: 'flex', justifyContent: 'flex-start', mb: 1 }}>
            <CircularProgress size={22} sx={{ ml: 1 }} />
          </Box>
        )}
        <div ref={bottomRef} />
      </Paper>

      <Box component="form" onSubmit={handleSend} sx={{ display: 'flex', gap: 1 }}>
        <TextField
          fullWidth
          size="small"
          placeholder="Ask anything — workouts, food, motivation..."
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={loading || bootLoading}
          sx={{ bgcolor: 'background.paper' }}
        />
        <IconButton
          type="submit"
          color="primary"
          disabled={loading || bootLoading || !input.trim()}
          sx={{
            bgcolor: 'primary.main',
            color: 'primary.contrastText',
            '&:hover': { bgcolor: 'primary.dark' },
            '&.Mui-disabled': { bgcolor: 'action.disabledBackground' }
          }}
        >
          <SendIcon />
        </IconButton>
      </Box>
    </Box>
  );
};

export default CoachPage;
