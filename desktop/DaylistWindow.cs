using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace Daylist.Desktop
{
    internal sealed class DaylistWindow : Form
    {
        private static readonly string AddressFile = Path.Combine(Program.DataPath, "server.txt");
        private readonly WebView2 web = new WebView2 { Dock = DockStyle.Fill };
        private readonly TaskbarBadge badge = new TaskbarBadge();
        private readonly ToolStripStatusLabel statusText = new ToolStripStatusLabel();
        private readonly StatusStrip status = new StatusStrip { Visible = false };
        private Uri address;
        private ulong activeNavigation;

        internal DaylistWindow()
        {
            Text = "Daylist";
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            StartPosition = FormStartPosition.CenterScreen;
            Size = new Size(1080, 770);
            MinimumSize = new Size(480, 430);

            var menu = new MenuStrip();
            var connection = new ToolStripMenuItem("&Connection");
            var change = new ToolStripMenuItem("&Server address…");
            change.Click += (_, __) => ChooseServer();
            var reload = new ToolStripMenuItem("&Reload");
            reload.ShortcutKeys = Keys.Control | Keys.R;
            reload.Click += (_, __) => Navigate();
            connection.DropDownItems.AddRange(new[] { change, reload });
            menu.Items.Add(connection);
            MainMenuStrip = menu;
            status.Items.Add(statusText);
            Controls.Add(web);
            Controls.Add(status);
            Controls.Add(menu);
        }

        protected override async void OnShown(EventArgs e)
        {
            base.OnShown(e);
            try
            {
                await InitializeWebView();
                if (IsDisposed) return;
                if (File.Exists(AddressFile) && TryAddress(File.ReadAllText(AddressFile), out address))
                {
                    Navigate();
                }
                else
                {
                    ShowStatus("Choose Connection → Server address to connect to Daylist.");
                    ChooseServer();
                }
            }
            catch (WebView2RuntimeNotFoundException)
            {
                ShowStatus("Install the Microsoft Edge WebView2 Runtime, then restart Daylist.");
            }
            catch (Exception ex) when (ex is IOException || ex is UnauthorizedAccessException || ex is InvalidOperationException || ex is System.Runtime.InteropServices.COMException)
            {
                if (!IsDisposed) ShowStatus("Daylist could not initialize. " + ex.Message);
            }
        }

        private async Task InitializeWebView()
        {
            Directory.CreateDirectory(Program.DataPath);
            var environment = await CoreWebView2Environment.CreateAsync(userDataFolder: Path.Combine(Program.DataPath, "WebView"));
            if (IsDisposed) return;
            await web.EnsureCoreWebView2Async(environment);
            var core = web.CoreWebView2;
            core.Settings.AreDevToolsEnabled = false;
            core.Settings.AreDefaultContextMenusEnabled = false;
            core.Settings.AreHostObjectsAllowed = false;
            core.Settings.IsWebMessageEnabled = true;
            core.NavigationStarting += (_, args) =>
            {
                if (!MatchesServer(args.Uri))
                {
                    args.Cancel = true;
                    if (args.IsUserInitiated) OpenExternal(args.Uri);
                    else ShowStatus("The server redirected to a different address. Check the URL in Connection.");
                    return;
                }
                activeNavigation = args.NavigationId;
                badge.Set(Handle, 0);
            };
            core.NavigationCompleted += (_, args) =>
            {
                if (args.NavigationId != activeNavigation) return;
                if (args.IsSuccess) status.Visible = false;
                else if (args.WebErrorStatus != CoreWebView2WebErrorStatus.OperationCanceled)
                    ShowStatus("Could not reach the Daylist server. Check the address and choose Connection → Reload.");
            };
            core.NewWindowRequested += (_, args) =>
            {
                args.Handled = true;
                if (args.IsUserInitiated) OpenExternal(args.Uri);
            };
            core.WebMessageReceived += (_, args) =>
            {
                if (!MatchesServer(args.Source)) return;
                string message;
                try { message = args.TryGetWebMessageAsString(); }
                catch (ArgumentException) { return; }
                const string prefix = "daylist:due-today:";
                if (message.StartsWith(prefix, StringComparison.Ordinal) &&
                    int.TryParse(message.Substring(prefix.Length), out int count) && count >= 0)
                    badge.Set(Handle, count);
            };
        }

        private void ChooseServer()
        {
            if (web.CoreWebView2 == null) return;
            using (var dialog = new Form
            {
                Text = "Daylist server",
                FormBorderStyle = FormBorderStyle.FixedDialog,
                StartPosition = FormStartPosition.CenterParent,
                ClientSize = new Size(450, 138),
                MaximizeBox = false,
                MinimizeBox = false,
                ShowInTaskbar = false
            })
            {
                var label = new Label
                {
                    Text = "Enter your office Daylist URL or use localhost for the demo.",
                    AutoSize = true,
                    Location = new Point(14, 14)
                };
                var input = new TextBox
                {
                    Text = address?.AbsoluteUri ?? "http://localhost:3000",
                    Bounds = new Rectangle(14, 42, 421, 24),
                    AccessibleName = "Daylist server address"
                };
                var connect = new Button { Text = "Connect", Bounds = new Rectangle(272, 88, 78, 28) };
                var cancel = new Button { Text = "Cancel", DialogResult = DialogResult.Cancel, Bounds = new Rectangle(357, 88, 78, 28) };
                connect.Click += (_, __) =>
                {
                    if (!TryAddress(input.Text, out Uri selected))
                    {
                        MessageBox.Show(dialog, "Enter an HTTPS server URL or an HTTP URL on localhost, without a path.",
                            "Daylist server", MessageBoxButtons.OK, MessageBoxIcon.Information);
                        return;
                    }
                    try { File.WriteAllText(AddressFile, selected.AbsoluteUri); }
                    catch (Exception ex) when (ex is IOException || ex is UnauthorizedAccessException)
                    {
                        MessageBox.Show(dialog, "Could not save the server address.", "Daylist server",
                            MessageBoxButtons.OK, MessageBoxIcon.Error);
                        return;
                    }
                    address = selected;
                    dialog.DialogResult = DialogResult.OK;
                };
                dialog.Controls.AddRange(new Control[] { label, input, connect, cancel });
                dialog.AcceptButton = connect;
                dialog.CancelButton = cancel;
                dialog.ActiveControl = input;
                if (dialog.ShowDialog(this) == DialogResult.OK) Navigate();
            }
        }

        private void Navigate()
        {
            if (address == null || web.CoreWebView2 == null) return;
            ShowStatus("Connecting to " + address.Authority + "…");
            web.CoreWebView2.Navigate(address.AbsoluteUri);
        }

        private void ShowStatus(string message)
        {
            statusText.Text = message;
            status.Visible = true;
        }

        private static bool TryAddress(string text, out Uri selected)
        {
            return Uri.TryCreate(text.Trim(), UriKind.Absolute, out selected) &&
                (selected.Scheme == "https" || (selected.Scheme == "http" && selected.IsLoopback)) &&
                !string.IsNullOrEmpty(selected.Host) && selected.UserInfo.Length == 0 &&
                selected.AbsolutePath == "/" && selected.Query.Length == 0 && selected.Fragment.Length == 0;
        }

        private bool MatchesServer(string text)
        {
            return address != null && Uri.TryCreate(text, UriKind.Absolute, out Uri parsed) &&
                string.Equals(address.GetLeftPart(UriPartial.Authority), parsed.GetLeftPart(UriPartial.Authority),
                    StringComparison.OrdinalIgnoreCase);
        }

        private static void OpenExternal(string text)
        {
            if (!Uri.TryCreate(text, UriKind.Absolute, out Uri parsed) ||
                (parsed.Scheme != "https" && parsed.Scheme != "http")) return;
            try { Process.Start(new ProcessStartInfo(parsed.AbsoluteUri) { UseShellExecute = true }); }
            catch (System.ComponentModel.Win32Exception) { }
        }

        protected override void WndProc(ref Message message)
        {
            base.WndProc(ref message);
            if (message.Msg == TaskbarBadge.ButtonCreated) badge?.Refresh(message.HWnd);
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing) badge.Dispose();
            base.Dispose(disposing);
        }
    }
}
