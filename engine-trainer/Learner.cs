using System;
using DoubleCube.Engine;

namespace DoubleCube.Trainer
{
    /// <summary>
    /// Nudges a network's answers toward better ones. Several learners, one per thread, change the same
    /// network without waiting for each other: the rare lost update costs less than the waiting would.
    /// </summary>
    public sealed class Learner
    {
        private readonly int[] _indices = new int[Network.MaxActiveInputs];
        private readonly float[] _values = new float[Network.MaxActiveInputs];
        private readonly float[] _outputs = new float[Network.OutputCount];
        private readonly float[] _targets = new float[Network.OutputCount];
        private readonly float[] _sums;
        private readonly float[] _hidden;
        private readonly float[] _blame;

        public Learner(Brain brain)
        {
            int size = Math.Max(brain.Contact.HiddenCount, brain.Race.HiddenCount);
            _sums = new float[size];
            _hidden = new float[size];
            _blame = new float[size];
        }

        /// <summary>Starts a network with small random weights.</summary>
        public static Network CreateNetwork(int hiddenCount, Random rng)
        {
            var network = new Network(hiddenCount);
            for (int i = 0; i < network.InputWeights.Length; i++) network.InputWeights[i] = (float)(rng.NextDouble() - 0.5) * 0.4f;
            for (int i = 0; i < network.OutputWeights.Length; i++) network.OutputWeights[i] = (float)(rng.NextDouble() - 0.5) * 0.1f;
            for (int i = 0; i < network.HiddenBias.Length; i++) network.HiddenBias[i] = 0.1f;
            return network;
        }

        /// <param name="cells">A position whose first half belongs to the player about to roll.</param>
        /// <returns>How far off the answer was, squared.</returns>
        public float Learn(Brain brain, sbyte[] cells, in Chances target, float rate)
        {
            Network network = Cells.HasContact(cells, 0) ? brain.Contact : brain.Race;
            int size = network.HiddenCount;
            int count = Network.ReadInputs(cells, 0, Cells.Side, _indices, _values);
            network.StartSums(_sums);
            for (int i = 0; i < count; i++)
            {
                Network.AddScaled(_sums, 0, network.InputWeights, _indices[i] * size, _values[i], size);
            }
            network.Finish(_sums, _hidden, _outputs);

            _targets[0] = target.Win;
            _targets[1] = target.WinGammon;
            _targets[2] = target.WinBackgammon;
            _targets[3] = target.LoseGammon;
            _targets[4] = target.LoseBackgammon;
            bool canWinGammon = cells[Cells.Side + Cells.Off] == 0;
            bool canLoseGammon = cells[Cells.Off] == 0;

            float loss = 0f;
            Array.Clear(_blame, 0, size);
            for (int o = 0; o < Network.OutputCount; o++)
            {
                // The evaluator already knows these are zero, so the network needn't spend effort on them.
                if (o is 1 or 2 && !canWinGammon) continue;
                if (o is 3 or 4 && !canLoseGammon) continue;

                float error = _targets[o] - _outputs[o];
                loss += error * error;
                Network.AddScaled(_blame, 0, network.OutputWeights, o * size, error, size);
                Network.AddScaled(network.OutputWeights, o * size, _hidden, 0, rate * error, size);
                network.OutputBias[o] += rate * error;
            }

            for (int h = 0; h < size; h++)
            {
                if (_hidden[h] <= 0f) _blame[h] = 0f;
            }
            for (int i = 0; i < count; i++)
            {
                Network.AddScaled(network.InputWeights, _indices[i] * size, _blame, 0, rate * _values[i], size);
            }
            Network.AddScaled(network.HiddenBias, 0, _blame, 0, rate, size);
            return loss;
        }
    }
}
