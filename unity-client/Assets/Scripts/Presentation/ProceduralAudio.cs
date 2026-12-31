using System;
using UnityEngine;

namespace OpenBackgammon.Presentation
{
    /// <summary>
    /// Generates and plays warm procedural parlor audio clips (wooden checker clack,
    /// dice tumble, blot hit thump, bear-off chime, turn chime, UI click, victory chord)
    /// with zero external audio asset dependencies.
    /// </summary>
    public class ProceduralAudio : MonoBehaviour
    {
        private const string PrefKeySfxVolume = "obg_sfx_volume";
        private const int SampleRate = 44100;

        public static ProceduralAudio Instance { get; private set; }

        public float SfxVolume { get; private set; } = 0.85f;

        private AudioSource _source;
        private AudioClip _clipCheckerMove;
        private AudioClip _clipDiceRoll;
        private AudioClip _clipHit;
        private AudioClip _clipBearOff;
        private AudioClip _clipTurnChime;
        private AudioClip _clipUiClick;
        private AudioClip _clipVictory;
        private bool _initialized;

        private void Awake()
        {
            if (Instance != null && Instance != this)
            {
                Destroy(gameObject);
                return;
            }

            Instance = this;
            EnsureInitialized();
        }

        public void EnsureInitialized()
        {
            if (_initialized) return;
            _initialized = true;

            SfxVolume = Mathf.Clamp01(PlayerPrefs.GetFloat(PrefKeySfxVolume, 0.85f));

            _source = GetComponent<AudioSource>();
            if (_source == null)
            {
                _source = gameObject.AddComponent<AudioSource>();
            }
            _source.playOnAwake = false;
            _source.spatialBlend = 0f;
            _source.volume = SfxVolume;

            _clipCheckerMove = BuildCheckerMoveClip();
            _clipDiceRoll = BuildDiceRollClip();
            _clipHit = BuildHitClip();
            _clipBearOff = BuildBearOffClip();
            _clipTurnChime = BuildTurnChimeClip();
            _clipUiClick = BuildUiClickClip();
            _clipVictory = BuildVictoryClip();
        }

        public void SetSfxVolume(float v)
        {
            EnsureInitialized();
            SfxVolume = Mathf.Clamp01(v);
            if (_source != null) _source.volume = SfxVolume;
            PlayerPrefs.SetFloat(PrefKeySfxVolume, SfxVolume);
            PlayerPrefs.Save();
        }

        public void PlayCheckerMove() => PlayOneShot(_clipCheckerMove, 0.9f, UnityEngine.Random.Range(0.95f, 1.06f));
        public void PlayDiceRoll() => PlayOneShot(_clipDiceRoll, 0.95f, UnityEngine.Random.Range(0.94f, 1.05f));
        public void PlayHit() => PlayOneShot(_clipHit, 1.0f, UnityEngine.Random.Range(0.96f, 1.04f));
        public void PlayBearOff() => PlayOneShot(_clipBearOff, 0.85f, 1.0f);
        public void PlayTurnChime() => PlayOneShot(_clipTurnChime, 0.65f, 1.0f);
        public void PlayUiClick() => PlayOneShot(_clipUiClick, 0.7f, UnityEngine.Random.Range(0.98f, 1.03f));
        public void PlayVictory() => PlayOneShot(_clipVictory, 0.9f, 1.0f);

        private void PlayOneShot(AudioClip clip, float scale, float pitch)
        {
            EnsureInitialized();
            if (_source == null || clip == null || SfxVolume <= 0.001f) return;
            _source.pitch = pitch;
            _source.PlayOneShot(clip, Mathf.Clamp01(scale));
        }

        private static AudioClip CreateClip(string name, float[] samples)
        {
            var clip = AudioClip.Create(name, samples.Length, 1, SampleRate, false);
            clip.SetData(samples, 0);
            return clip;
        }

        private static AudioClip BuildCheckerMoveClip()
        {
            int count = (int)(SampleRate * 0.095f);
            float[] data = new float[count];
            var rng = new System.Random(101);
            for (int i = 0; i < count; i++)
            {
                float t = (float)i / SampleRate;
                float env = Mathf.Exp(-t * 58f);
                float clickEnv = Mathf.Exp(-t * 240f);
                float woodBody = Mathf.Sin(2f * Mathf.PI * 360f * t) * 0.52f
                               + Mathf.Sin(2f * Mathf.PI * 740f * t) * 0.28f
                               + Mathf.Sin(2f * Mathf.PI * 1420f * t) * 0.14f;
                float noise = (float)(rng.NextDouble() * 2.0 - 1.0) * clickEnv * 0.45f;
                data[i] = Mathf.Clamp((woodBody * env + noise) * 0.85f, -1f, 1f);
            }
            return CreateClip("OBG_CheckerMove", data);
        }

        private static AudioClip BuildDiceRollClip()
        {
            int count = (int)(SampleRate * 0.52f);
            float[] data = new float[count];
            var rng = new System.Random(202);

            float[] tapTimes = { 0.00f, 0.065f, 0.135f, 0.205f, 0.28f, 0.355f, 0.42f };
            float[] tapGains = { 0.85f, 0.95f, 0.78f, 0.65f, 0.50f, 0.34f, 0.22f };
            float[] tapFreqs = { 980f, 1220f, 890f, 1140f, 940f, 1080f, 860f };

            for (int k = 0; k < tapTimes.Length; k++)
            {
                int start = (int)(tapTimes[k] * SampleRate);
                int len = (int)(0.055f * SampleRate);
                float freq = tapFreqs[k];
                float gain = tapGains[k];

                for (int j = 0; j < len && start + j < count; j++)
                {
                    float t = (float)j / SampleRate;
                    float env = Mathf.Exp(-t * 95f);
                    float transient = Mathf.Exp(-t * 320f);
                    float tone = Mathf.Sin(2f * Mathf.PI * freq * t) * 0.45f
                               + Mathf.Sin(2f * Mathf.PI * (freq * 1.63f) * t) * 0.25f;
                    float rattle = (float)(rng.NextDouble() * 2.0 - 1.0) * transient * 0.55f;
                    data[start + j] = Mathf.Clamp(data[start + j] + (tone * env + rattle) * gain * 0.7f, -1f, 1f);
                }
            }

            return CreateClip("OBG_DiceRoll", data);
        }

        private static AudioClip BuildHitClip()
        {
            int count = (int)(SampleRate * 0.16f);
            float[] data = new float[count];
            var rng = new System.Random(303);
            for (int i = 0; i < count; i++)
            {
                float t = (float)i / SampleRate;
                float lowEnv = Mathf.Exp(-t * 28f);
                float snapEnv = Mathf.Exp(-t * 170f);
                float pitchSweep = Mathf.Lerp(190f, 95f, Mathf.Clamp01(t * 10f));
                float thump = Mathf.Sin(2f * Mathf.PI * pitchSweep * t) * lowEnv * 0.75f;
                float clack = Mathf.Sin(2f * Mathf.PI * 620f * t) * snapEnv * 0.4f;
                float noise = (float)(rng.NextDouble() * 2.0 - 1.0) * snapEnv * 0.4f;
                data[i] = Mathf.Clamp((thump + clack + noise) * 0.9f, -1f, 1f);
            }
            return CreateClip("OBG_Hit", data);
        }

        private static AudioClip BuildBearOffClip()
        {
            int count = (int)(SampleRate * 0.34f);
            float[] data = new float[count];
            float[] notes = { 523.25f, 783.99f }; // C5 -> G5
            float[] starts = { 0.0f, 0.085f };

            for (int n = 0; n < notes.Length; n++)
            {
                int startSample = (int)(starts[n] * SampleRate);
                float f = notes[n];
                for (int i = startSample; i < count; i++)
                {
                    float t = (float)(i - startSample) / SampleRate;
                    float attack = Mathf.Clamp01(t / 0.008f);
                    float env = attack * Mathf.Exp(-t * 11f);
                    float s = Mathf.Sin(2f * Mathf.PI * f * t) * 0.65f
                            + Mathf.Sin(2f * Mathf.PI * (f * 2f) * t) * 0.22f
                            + Mathf.Sin(2f * Mathf.PI * (f * 3f) * t) * 0.08f;
                    data[i] = Mathf.Clamp(data[i] + s * env * 0.55f, -1f, 1f);
                }
            }
            return CreateClip("OBG_BearOff", data);
        }

        private static AudioClip BuildTurnChimeClip()
        {
            int count = (int)(SampleRate * 0.24f);
            float[] data = new float[count];
            const float f = 659.25f; // E5
            for (int i = 0; i < count; i++)
            {
                float t = (float)i / SampleRate;
                float attack = Mathf.Clamp01(t / 0.01f);
                float env = attack * Mathf.Exp(-t * 14f);
                float s = Mathf.Sin(2f * Mathf.PI * f * t) * 0.7f
                        + Mathf.Sin(2f * Mathf.PI * (f * 2f) * t) * 0.2f;
                data[i] = Mathf.Clamp(s * env * 0.5f, -1f, 1f);
            }
            return CreateClip("OBG_TurnChime", data);
        }

        private static AudioClip BuildUiClickClip()
        {
            int count = (int)(SampleRate * 0.042f);
            float[] data = new float[count];
            var rng = new System.Random(404);
            for (int i = 0; i < count; i++)
            {
                float t = (float)i / SampleRate;
                float env = Mathf.Exp(-t * 150f);
                float tone = Mathf.Sin(2f * Mathf.PI * 1150f * t) * 0.55f
                           + Mathf.Sin(2f * Mathf.PI * 2100f * t) * 0.25f;
                float tick = (float)(rng.NextDouble() * 2.0 - 1.0) * Mathf.Exp(-t * 360f) * 0.25f;
                data[i] = Mathf.Clamp((tone * env + tick) * 0.65f, -1f, 1f);
            }
            return CreateClip("OBG_UiClick", data);
        }

        private static AudioClip BuildVictoryClip()
        {
            int count = (int)(SampleRate * 1.15f);
            float[] data = new float[count];
            float[] freqs = { 261.63f, 329.63f, 392.00f, 493.88f, 587.33f }; // Cmaj9
            float[] starts = { 0.00f, 0.07f, 0.14f, 0.21f, 0.29f };

            for (int n = 0; n < freqs.Length; n++)
            {
                int startSample = (int)(starts[n] * SampleRate);
                float f = freqs[n];
                for (int i = startSample; i < count; i++)
                {
                    float t = (float)(i - startSample) / SampleRate;
                    float attack = Mathf.Clamp01(t / 0.015f);
                    float env = attack * Mathf.Exp(-t * 3.2f);
                    float s = Mathf.Sin(2f * Mathf.PI * f * t) * 0.62f
                            + Mathf.Sin(2f * Mathf.PI * (f * 2f) * t) * 0.22f
                            + Mathf.Sin(2f * Mathf.PI * (f * 3f) * t) * 0.07f;
                    data[i] = Mathf.Clamp(data[i] + s * env * 0.30f, -1f, 1f);
                }
            }
            return CreateClip("OBG_Victory", data);
        }

        private void OnDestroy()
        {
            if (Instance == this) Instance = null;
            DestroyClip(ref _clipCheckerMove);
            DestroyClip(ref _clipDiceRoll);
            DestroyClip(ref _clipHit);
            DestroyClip(ref _clipBearOff);
            DestroyClip(ref _clipTurnChime);
            DestroyClip(ref _clipUiClick);
            DestroyClip(ref _clipVictory);
        }

        private static void DestroyClip(ref AudioClip clip)
        {
            if (clip != null)
            {
                Destroy(clip);
                clip = null;
            }
        }
    }
}
