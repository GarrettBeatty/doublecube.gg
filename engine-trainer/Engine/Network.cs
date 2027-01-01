using System;
using System.IO;
#if NET8_0_OR_GREATER
using System.Numerics;
using System.Runtime.InteropServices;
#endif

namespace DoubleCube.Engine
{
    /// <summary>
    /// A small neural network that estimates <see cref="Chances"/> from a position:
    /// checker counts in, one hidden layer, five chances out.
    /// </summary>
    public sealed class Network
    {
        private const int InputsPerCell = 4;
        public const int InputCount = Cells.Length * InputsPerCell;
        public const int OutputCount = 5;

        /// <summary>Room for the inputs of any position. Each checker adds at most two.</summary>
        public const int MaxActiveInputs = 2 * 15 * 2;

        public readonly int HiddenCount;

        /// <summary>For each input, its weight to every hidden unit.</summary>
        public readonly float[] InputWeights;
        public readonly float[] HiddenBias;

        /// <summary>For each output, its weight from every hidden unit.</summary>
        public readonly float[] OutputWeights;
        public readonly float[] OutputBias;

        public Network(int hiddenCount)
        {
            HiddenCount = hiddenCount;
            InputWeights = new float[InputCount * hiddenCount];
            HiddenBias = new float[hiddenCount];
            OutputWeights = new float[OutputCount * hiddenCount];
            OutputBias = new float[OutputCount];
        }

        /// <summary>Lists the inputs that aren't zero, for the player whose half starts at <paramref name="roller"/>.</summary>
        public static int ReadInputs(sbyte[] cells, int roller, int other, int[] indices, float[] values)
        {
            int count = 0;
            for (int cell = 0; cell < Cells.Length; cell++)
            {
                int checkers = CellAt(cells, roller, other, cell);
                if (checkers == 0) continue;
                for (int part = 0; part < InputsPerCell; part++)
                {
                    float value = InputValue(cell, checkers, part);
                    if (value == 0f) continue;
                    indices[count] = cell * InputsPerCell + part;
                    values[count++] = value;
                }
            }
            return count;
        }

        /// <summary>The checkers in one of the 52 cells, counting the roller's half first.</summary>
        public static int CellAt(sbyte[] cells, int roller, int other, int cell)
        {
            return cell < Cells.Side ? cells[roller + cell] : cells[other + cell - Cells.Side];
        }

        /// <summary>One of the four inputs that describe a cell. All are zero when it's empty.</summary>
        private static float InputValue(int cell, int checkers, int part)
        {
            int distance = cell < Cells.Side ? cell : cell - Cells.Side;
            if (distance == Cells.Off)
            {
                // The first checker off rules out losing a gammon.
                return part == 0 ? (checkers > 0 ? 1f : 0f) : part == 1 ? checkers / 15f : 0f;
            }
            if (distance == Cells.Bar)
            {
                return part == 0 ? (checkers > 0 ? 1f : 0f) : part == 1 ? checkers * 0.5f : 0f;
            }

            // A lone checker and a made point mean very different things, so each gets its own input.
            switch (part)
            {
                case 0: return checkers == 1 ? 1f : 0f;
                case 1: return checkers >= 2 ? 1f : 0f;
                case 2: return checkers >= 3 ? 1f : 0f;
                default: return checkers >= 4 ? (checkers - 3) * 0.5f : 0f;
            }
        }

        /// <summary>Adds up the hidden layer from nothing.</summary>
        public void StartSums(float[] sums)
        {
            Array.Copy(HiddenBias, sums, HiddenCount);
        }

        /// <summary>Adjusts the hidden layer's sums for one cell that went from one number of checkers to another.</summary>
        public void ChangeCell(float[] sums, int cell, int before, int after)
        {
            for (int part = 0; part < InputsPerCell; part++)
            {
                float change = InputValue(cell, after, part) - InputValue(cell, before, part);
                if (change != 0f) AddScaled(sums, 0, InputWeights, (cell * InputsPerCell + part) * HiddenCount, change, HiddenCount);
            }
        }

        /// <param name="sums">The hidden layer's sums, which stay as they are.</param>
        /// <param name="hidden">Receives the hidden layer's values.</param>
        /// <param name="outputs">Receives the five chances.</param>
        public void Finish(float[] sums, float[] hidden, float[] outputs)
        {
            for (int h = 0; h < HiddenCount; h++) hidden[h] = sums[h] > 0f ? sums[h] : 0f;
            for (int o = 0; o < OutputCount; o++)
            {
                float sum = OutputBias[o] + Dot(hidden, OutputWeights, o * HiddenCount, HiddenCount);
                outputs[o] = 1f / (1f + (float)Math.Exp(-sum));
            }
        }

        /// <summary>target += source * scale</summary>
        public static void AddScaled(float[] target, int targetStart, float[] source, int sourceStart, float scale, int length)
        {
            int i = 0;
#if NET8_0_OR_GREATER
            // Several numbers at a time while training. The game's own compilers don't handle this well.
            Span<Vector<float>> to = MemoryMarshal.Cast<float, Vector<float>>(target.AsSpan(targetStart, length));
            ReadOnlySpan<Vector<float>> from = MemoryMarshal.Cast<float, Vector<float>>(source.AsSpan(sourceStart, length));
            var scales = new Vector<float>(scale);
            for (int v = 0; v < to.Length && v < from.Length; v++) to[v] += from[v] * scales;
            i = to.Length * Vector<float>.Count;
#endif
            for (; i < length; i++) target[targetStart + i] += source[sourceStart + i] * scale;
        }

        private static float Dot(float[] a, float[] b, int bStart, int length)
        {
            float sum = 0f;
            int i = 0;
#if NET8_0_OR_GREATER
            ReadOnlySpan<Vector<float>> x = MemoryMarshal.Cast<float, Vector<float>>(a.AsSpan(0, length));
            ReadOnlySpan<Vector<float>> y = MemoryMarshal.Cast<float, Vector<float>>(b.AsSpan(bStart, length));
            Vector<float> sums = Vector<float>.Zero;
            for (int v = 0; v < x.Length && v < y.Length; v++) sums += x[v] * y[v];
            sum = Vector.Sum(sums);
            i = x.Length * Vector<float>.Count;
#endif
            for (; i < length; i++) sum += a[i] * b[bStart + i];
            return sum;
        }

        // ------------------------------------------------------------------
        // Storage
        // ------------------------------------------------------------------

        public void Save(BinaryWriter writer)
        {
            writer.Write(InputCount);
            writer.Write(HiddenCount);
            foreach (float[] block in new[] { InputWeights, HiddenBias, OutputWeights, OutputBias })
            {
                foreach (float value in block) writer.Write(value);
            }
        }

        public static Network Load(BinaryReader reader)
        {
            int inputs = reader.ReadInt32();
            int hidden = reader.ReadInt32();
            if (inputs != InputCount || hidden < 1 || hidden > 4096) throw new InvalidDataException("Not a network for this engine.");

            var network = new Network(hidden);
            foreach (float[] block in new[] { network.InputWeights, network.HiddenBias, network.OutputWeights, network.OutputBias })
            {
                for (int i = 0; i < block.Length; i++) block[i] = reader.ReadSingle();
            }
            return network;
        }
    }
}
