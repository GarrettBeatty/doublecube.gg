using System;
using System.Collections.Generic;
using System.Text;

namespace DoubleCube.Core
{
    /// <summary>Which lessons are done, and where the player stopped in the others.</summary>
    public sealed class TutorialProgress
    {
        private sealed class Entry
        {
            public bool Done;
            public int Step;
        }

        private readonly IReadOnlyList<Lesson> _lessons;
        private readonly Dictionary<string, Entry> _entries = new Dictionary<string, Entry>();

        public TutorialProgress(IReadOnlyList<Lesson> lessons)
        {
            _lessons = lessons;
        }

        /// <summary>Reads saved progress. Anything it doesn't understand is left out, so old saves always load.</summary>
        public static TutorialProgress FromText(string text, IReadOnlyList<Lesson> lessons)
        {
            var progress = new TutorialProgress(lessons);
            foreach (string part in (text ?? "").Split(';'))
            {
                string[] fields = part.Split(':');
                if (fields.Length != 3 || !int.TryParse(fields[1], out int done) || !int.TryParse(fields[2], out int step)) continue;
                progress._entries[fields[0]] = new Entry { Done = done == 1, Step = Math.Max(0, step) };
            }
            return progress;
        }

        public string ToText()
        {
            var text = new StringBuilder();
            foreach (KeyValuePair<string, Entry> entry in _entries)
            {
                if (text.Length > 0) text.Append(';');
                text.Append(entry.Key).Append(':').Append(entry.Value.Done ? 1 : 0).Append(':').Append(entry.Value.Step);
            }
            return text.ToString();
        }

        public bool HasStarted => _entries.Count > 0;

        public bool IsDone(Lesson lesson) => _entries.TryGetValue(lesson.Id, out Entry entry) && entry.Done;

        /// <summary>The step to pick the lesson up from: 0 when it's new or was finished.</summary>
        public int StepOf(Lesson lesson)
        {
            // A lesson may have become shorter since this was saved.
            return _entries.TryGetValue(lesson.Id, out Entry entry) && entry.Step < lesson.Steps.Count ? entry.Step : 0;
        }

        public int DoneCount
        {
            get
            {
                int count = 0;
                foreach (Lesson lesson in _lessons)
                {
                    if (IsDone(lesson)) count++;
                }
                return count;
            }
        }

        public bool IsAllDone => DoneCount == _lessons.Count;

        public void Reach(Lesson lesson, int step)
        {
            EntryOf(lesson).Step = step;
        }

        public void Finish(Lesson lesson)
        {
            Entry entry = EntryOf(lesson);
            entry.Done = true;
            entry.Step = 0;
        }

        /// <summary>The next lesson worth doing after this one: later ones first, then any left out. Null when all are done.</summary>
        /// <param name="lesson">The lesson just done, or null to look from the first one.</param>
        public Lesson NextAfter(Lesson lesson)
        {
            int current = _lessons.Count - 1;
            while (current >= 0 && _lessons[current] != lesson) current--;
            for (int i = 1; i <= _lessons.Count; i++)
            {
                Lesson next = _lessons[(current + i) % _lessons.Count];
                if (!IsDone(next)) return next;
            }
            return null;
        }

        private Entry EntryOf(Lesson lesson)
        {
            if (!_entries.TryGetValue(lesson.Id, out Entry entry)) _entries[lesson.Id] = entry = new Entry();
            return entry;
        }
    }
}
