using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Text;
using System.Runtime.InteropServices;

namespace Daylist.Desktop
{
    internal sealed class TaskbarBadge : IDisposable
    {
        internal static readonly int ButtonCreated = RegisterWindowMessage("TaskbarButtonCreated");
        private ITaskbarList3 taskbar;
        private int count;

        internal void Set(IntPtr window, int dueToday)
        {
            if (dueToday == count) return;
            count = dueToday;
            Refresh(window);
        }

        internal void Refresh(IntPtr window)
        {
            try
            {
                if (taskbar == null)
                {
                    var shell = (ITaskbarList3)new TaskbarList();
                    shell.HrInit();
                    taskbar = shell;
                }
                if (count == 0)
                {
                    taskbar.SetOverlayIcon(window, IntPtr.Zero, null);
                    return;
                }
                using (var image = new Bitmap(32, 32))
                using (var graphics = Graphics.FromImage(image))
                using (var fill = new SolidBrush(Color.FromArgb(29, 100, 207)))
                using (var font = new Font("Segoe UI", count > 99 ? 13 : 20, FontStyle.Bold, GraphicsUnit.Pixel))
                using (var format = new StringFormat { Alignment = StringAlignment.Center, LineAlignment = StringAlignment.Center })
                {
                    graphics.SmoothingMode = SmoothingMode.AntiAlias;
                    graphics.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;
                    graphics.FillEllipse(fill, 0, 0, 31, 31);
                    graphics.DrawString(count > 99 ? "99+" : count.ToString(), font, Brushes.White,
                        new RectangleF(0, 0, 31, 30), format);
                    IntPtr icon = image.GetHicon();
                    try { taskbar.SetOverlayIcon(window, icon, count + " open tasks due today"); }
                    finally { DestroyIcon(icon); }
                }
            }
            catch (COMException)
            {
                Dispose();
            }
        }

        public void Dispose()
        {
            if (taskbar == null) return;
            Marshal.ReleaseComObject(taskbar);
            taskbar = null;
        }

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern int RegisterWindowMessage(string name);

        [DllImport("user32.dll")]
        private static extern bool DestroyIcon(IntPtr icon);

        [ComImport, Guid("56FDF344-FD6D-11d0-958A-006097C9A090")]
        private class TaskbarList { }

        [ComImport, Guid("EA1AFB91-9E28-4B86-90E9-9E9F8A5EEFAF"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface ITaskbarList3
        {
            void HrInit();
            void AddTab(IntPtr window);
            void DeleteTab(IntPtr window);
            void ActivateTab(IntPtr window);
            void SetActiveAlt(IntPtr window);
            void MarkFullscreenWindow(IntPtr window, [MarshalAs(UnmanagedType.Bool)] bool fullscreen);
            void SetProgressValue(IntPtr window, ulong completed, ulong total);
            void SetProgressState(IntPtr window, uint flags);
            void RegisterTab(IntPtr tab, IntPtr window);
            void UnregisterTab(IntPtr tab);
            void SetTabOrder(IntPtr tab, IntPtr before);
            void SetTabActive(IntPtr tab, IntPtr window, uint reserved);
            void ThumbBarAddButtons(IntPtr window, uint count, IntPtr buttons);
            void ThumbBarUpdateButtons(IntPtr window, uint count, IntPtr buttons);
            void ThumbBarSetImageList(IntPtr window, IntPtr images);
            void SetOverlayIcon(IntPtr window, IntPtr icon, [MarshalAs(UnmanagedType.LPWStr)] string description);
        }
    }
}
