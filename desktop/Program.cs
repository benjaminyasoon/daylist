using System;
using System.IO;
using System.Windows.Forms;

namespace Daylist.Desktop
{
    internal static class Program
    {
        internal static readonly string DataPath = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Daylist", "Profile");

        [STAThread]
        private static void Main()
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new DaylistWindow());
        }
    }
}
