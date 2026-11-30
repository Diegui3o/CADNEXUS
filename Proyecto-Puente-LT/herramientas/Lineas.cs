using System;

namespace IaCad {
    public static class Lineas {
        public static double[] CambiarLongitud(double[] puntos, double nuevaLongitud) {
            if (puntos == null || puntos.Length != 4 || !Finito(nuevaLongitud) || nuevaLongitud <= 0)
                throw new ArgumentException("Se requieren dos puntos 2D y una longitud positiva.");
            foreach (double valor in puntos)
                if (!Finito(valor)) throw new ArgumentException("Coordenada no finita.");

            double dx = puntos[2] - puntos[0];
            double dy = puntos[3] - puntos[1];
            double escala = Math.Max(Math.Abs(dx), Math.Abs(dy));
            if (escala == 0 || !Finito(escala)) throw new ArgumentException("Direccion no valida.");
            dx /= escala;
            dy /= escala;
            double norma = Math.Sqrt(dx * dx + dy * dy);
            double x = puntos[0] + dx / norma * nuevaLongitud;
            double y = puntos[1] + dy / norma * nuevaLongitud;
            if (!Finito(x) || !Finito(y)) throw new ArgumentException("Extremo fuera de rango.");
            return new double[] { puntos[0], puntos[1], x, y };
        }
        private static bool Finito(double valor) {
            return !double.IsNaN(valor) && !double.IsInfinity(valor);
        }
    }
}