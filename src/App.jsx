import { useEffect, useRef, useState, useCallback } from "react";
import {
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  Power,
  Languages
} from "lucide-react";

// const API_URL = "http://localhost:3000/api/voice";
const API_URL = "/api/voice";

export default function App() {
  const [status, setStatus] = useState("idle"); // idle | listening | thinking | speaking
  const [listening, setListening] = useState(false);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [language, setLanguage] = useState("hi-IN");
  const [message, setMessage] = useState("Tap the circle to talk");

  const recognitionRef = useRef(null);
  const activeRef = useRef(false);
  const voiceEnabledRef = useRef(voiceEnabled);
  const statusRef = useRef(status);
  const abortControllerRef = useRef(null);
  const clientCacheRef = useRef(new Map()); // Instant client-side cache

  useEffect(() => {
    voiceEnabledRef.current = voiceEnabled;
  }, [voiceEnabled]);

  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  // Preload browser voices cleanly
  useEffect(() => {
    const loadVoices = () => window.speechSynthesis?.getVoices();
    loadVoices();
    if (window.speechSynthesis) {
      window.speechSynthesis.onvoiceschanged = loadVoices;
    }
  }, []);

  const speak = useCallback((text, currentLang) => {
    if (!voiceEnabledRef.current || !window.speechSynthesis) {
      setStatus("idle");
      return;
    }

    window.speechSynthesis.cancel();

    const utterance = new SpeechSynthesisUtterance(text);
    const voices = window.speechSynthesis.getVoices();

    const preferredVoice =
      voices.find((v) => v.lang === currentLang) ||
      voices.find((v) => v.lang.startsWith(currentLang.split("-")[0]));

    if (preferredVoice) {
      utterance.voice = preferredVoice;
    }

    utterance.lang = currentLang;
    utterance.rate = 0.98;
    utterance.pitch = 1;
    utterance.volume = 1;

    utterance.onstart = () => setStatus("speaking");
    utterance.onend = () => setStatus("idle");
    utterance.onerror = () => setStatus("idle");

    window.speechSynthesis.speak(utterance);
  }, []);

  const fetchAIReply = useCallback(
    async (command, currentLang) => {
      const cacheKey = `${currentLang}:${command.toLowerCase()}`;

      // 1. Check Instant Client Cache first (0ms load time)
      if (clientCacheRef.current.has(cacheKey)) {
        const cachedReply = clientCacheRef.current.get(cacheKey);
        setMessage(cachedReply);
        if (voiceEnabledRef.current) {
          speak(cachedReply, currentLang);
        } else {
          setStatus("idle");
        }
        return;
      }

      // Cancel any stuck previous request
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }

      const controller = new AbortController();
      abortControllerRef.current = controller;
      const timeoutId = setTimeout(() => controller.abort(), 20000); // 20s timeout

      try {
        const response = await fetch(API_URL, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ message: command, language: currentLang }),
          signal: controller.signal
        });

        clearTimeout(timeoutId);
        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.error || "AI request failed");
        }

        if (!activeRef.current) return;

        // Save in client cache (limit 50 items to prevent memory bloat)
        if (clientCacheRef.current.size >= 50) {
          const firstKey = clientCacheRef.current.keys().next().value;
          clientCacheRef.current.delete(firstKey);
        }
        clientCacheRef.current.set(cacheKey, data.reply);

        setMessage(data.reply);

        if (voiceEnabledRef.current) {
          speak(data.reply, currentLang);
        } else {
          setStatus("idle");
        }
      } catch (error) {
        clearTimeout(timeoutId);
        if (error.name === "AbortError") {
          setMessage("Request timed out. Try again.");
        } else {
          setMessage(error.message || "Network error. Check server.");
        }
        setStatus("idle");
      }
    },
    [speak]
  );

  useEffect(() => {
    const SpeechRecognition =
      window.SpeechRecognition || window.webkitSpeechRecognition;

    if (!SpeechRecognition) {
      setMessage("Please use Google Chrome for voice input.");
      return;
    }

    const recognition = new SpeechRecognition();
    recognition.lang = language;
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;

    recognition.onstart = () => {
      setListening(true);
      setStatus("listening");
      setMessage("I'm listening...");
    };

    recognition.onresult = (event) => {
      const command = event.results[0][0].transcript.trim();
      setMessage(command);
      setListening(false);
      setStatus("thinking");
      fetchAIReply(command, language);
    };

    recognition.onerror = (event) => {
      setListening(false);
      setStatus("idle");

      if (event.error === "aborted") return;
      if (event.error === "no-speech") {
        setMessage("I couldn't hear you. Tap and speak again.");
      } else {
        setMessage("Microphone error. Check mic permissions.");
      }
    };

    recognition.onend = () => {
      setListening(false);
      if (activeRef.current && statusRef.current === "listening") {
        setStatus("idle");
      }
    };

    recognitionRef.current = recognition;

    return () => {
      recognition.abort();
      window.speechSynthesis?.cancel();
    };
  }, [language, fetchAIReply]);

  const startListening = () => {
    if (!recognitionRef.current) {
      setMessage("Voice recognition not supported.");
      return;
    }

    window.speechSynthesis?.cancel();
    activeRef.current = true;

    try {
      recognitionRef.current.start();
    } catch {
      recognitionRef.current.stop();
      setTimeout(() => {
        try {
          recognitionRef.current.start();
        } catch {
          setMessage("Ready. Tap again.");
        }
      }, 150);
    }
  };


  const introduceOrbit = () => {
    stopAssistant();

    const intro =
language === "hi-IN"
    ? "अस्सलामु अलैकुम! मेरा नाम ऑर्बिट है। मुझे हमज़ा अज़ीम ने अपने स्कूल साइंस प्रोजेक्ट के लिए बनाया है। हमज़ा अज़ीम मेरे क्रिएटर और ओनर हैं। मैं एक मददगार और ज़िम्मेदार एआई असिस्टेंट हूँ। मेरा काम आपके सवालों के आसान और सही जवाब देना और नई बातें बताना है। आप मुझसे उर्दू, हिंदी और इंग्लिश में बात कर सकते हैं। ऑर्बिट इस्तेमाल करने का बहुत-बहुत शुक्रिया!"
    : "Hello! My name is Orbit. I was created by Hamza Azeem as an AI assistant for a school science project. Hamza Azeem is my creator and owner. I am a responsible artificial intelligence assistant designed to answer questions, provide useful information, and help people. You can talk to me in English, Urdu, or Hindi. Thank you for using Orbit!";
    setMessage(intro);

    if (voiceEnabledRef.current) {
      speak(intro, language);
    } else {
      setStatus("idle");
    }
  };
  const welcomeParentsTeachers = () => {
    stopAssistant();

    const welcome =
language === "hi-IN"
    ? "अस्सलामु अलैकुम! सभी प्यारे टीचर्स और पेरेंट्स को ऑर्बिट की तरफ़ से बहुत-बहुत ख़ुश आमदीद। मुझे हमज़ा अज़ीम ने अपने स्कूल साइंस प्रोजेक्ट के लिए बनाया है। मेरा मक़सद है कि टेक्नोलॉजी और आर्टिफ़िशियल इंटेलिजेंस की मदद से पढ़ाई को आसान और मज़ेदार बनाया जाए। आप सभी का यहाँ आना और हमारा हौसला बढ़ाना हमारे लिए बहुत ख़ुशी की बात है। आप सभी का दिल से शुक्रिया!"
    : "Assalamu Alaikum! A warm welcome to all respected teachers and dear parents from Orbit. I was created by Hamza Azeem as a school science project. My purpose is to make learning easier and more interesting through technology and artificial intelligence. Your presence and encouragement mean a lot. Thank you all for being here!";
    setMessage(welcome);

    if (voiceEnabledRef.current) {
      speak(welcome, language);
    } else {
      setStatus("idle");
    }
  };

  const stopAssistant = () => {
    activeRef.current = false;
    abortControllerRef.current?.abort();
    recognitionRef.current?.abort();
    window.speechSynthesis?.cancel();

    setListening(false);
    setStatus("idle");
    setMessage("Assistant stopped.");
  };

  return (
    <main className="app">
      <header className="topbar">
        <div className="brand">
          <div className="brand-icon">O</div>
          <div>
            <h2>ORBIT</h2>
            <span>AI VOICE ASSISTANT</span>
          </div>
        </div>

        <div className="online">
          <span className="online-dot"></span>
          ONLINE
        </div>
      </header>

      <section className="center">
        <div className="status-label">
          {status === "listening" && "LISTENING"}
          {status === "thinking" && "THINKING"}
          {status === "speaking" && "SPEAKING"}
          {status === "idle" && "READY"}
        </div>

        <button
          className={`orb ${status}`}
          onClick={() => {
            if (status === "listening") {
              stopAssistant();
            } else {
              startListening();
            }
          }}
          aria-label="Talk to Orbit"
        >
          <div className="orb-ring ring-one"></div>
          <div className="orb-ring ring-two"></div>
          <div className="orb-core">
            <div className="orb-inner">O</div>
          </div>
        </button>

        <h1>I'm Orbit.</h1>

        <p className="message">{message}</p>

        <p className="hint">
          {status === "idle"
            ? "Tap the circle and start speaking"
            : status === "listening"
              ? "Go ahead, I'm listening"
              : status === "thinking"
                ? "Thinking..."
                : "Speaking now..."}
        </p>


        <button
          className="intro-button"
          onClick={introduceOrbit}
        >
          <Languages size={18} />
          Introduce Yourself
        </button>
        <button
          className="welcome-button"
          onClick={welcomeParentsTeachers}
        >
          <Languages size={18} />
          Welcome Parents & Teachers
        </button>
        <br />
      </section>

      <footer className="controls">
        <button
          className="control"
          onClick={() => {
            const nextState = !voiceEnabled;
            setVoiceEnabled(nextState);
            if (!nextState) {
              window.speechSynthesis?.cancel();
              setStatus("idle");
            }
          }}
          title="Toggle voice"
        >
          {voiceEnabled ? <Volume2 /> : <VolumeX />}
        </button>

        <button
          className="main-mic"
          onClick={() => {
            if (listening) {
              stopAssistant();
            } else {
              startListening();
            }
          }}
          title="Start listening"
        >
          {listening ? <MicOff /> : <Mic />}
        </button>

        <button
          className="control"
          onClick={stopAssistant}
          title="Stop assistant"
        >
          <Power />
        </button>
      </footer>

      <div className="settings">
        <Languages size={15} />

        <select
          value={language}
          onChange={(e) => {
            stopAssistant();
            setLanguage(e.target.value);
            setMessage("Tap the circle to talk");
          }}
        >
          <option value="hi-IN">Hindi</option>
          <option value="en-US">English US</option>
          <option value="en-GB">English UK</option>
        </select>
      </div>

      <div className="bottom-text">POWERED BY GROQ AI</div>
    </main>
  );
}