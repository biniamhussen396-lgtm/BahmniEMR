import os
import tkinter as tk
from tkinter import messagebox
import json
from sent_to_elis import connect_to_elis 

class CustomListbox(tk.Listbox):
    def __init__(self, master, **kwargs):
        tk.Listbox.__init__(self, master, **kwargs)
        self.highlighted_row = None

    def highlight_row(self, index):
        self.highlighted_row = index
        self.selection_set(index)
        self.itemconfig(index, {'bg': 'lightblue'})

    def unhighlight_row(self, index):
        self.highlighted_row = None
        self.selection_clear(index)
        self.itemconfig(index, {'bg': 'lightblue'})

    def toggle_highlight(self, index):
        if self.highlighted_row == index:
            self.unhighlight_row(index)
        else:
            self.highlight_row(index)

    def get_highlighted_index(self):
        return self.highlighted_row

class App:
    def __init__(self, master):
        self.master = master
        self.master.title("ELIS Data Sender")

        # Update the geometry to center the window on the screen
        self.center_window()

        # Bind the resize event to the center_window function
        self.master.bind("<Configure>", self.center_window)

        # Header Label
        header_label = tk.Label(master, text="ELIS Data Sender", font=("Helvetica", 16, "bold"))
        header_label.grid(row=0, column=0, columnspan=4, pady=10)

        # Status Label
        self.status_label_var = tk.StringVar()
        self.status_label = tk.Label(master, textvariable=self.status_label_var, font=("Helvetica", 12), fg="green")
        self.status_label.grid(row=1, column=0, columnspan=4, pady=10)
        self.update_status_label()

        # Listbox Frame
        listbox_frame = tk.Frame(master)
        listbox_frame.grid(row=2, column=0, columnspan=4, pady=10)

        # Unsents Listbox
        self.unsent_data_listbox = CustomListbox(
            listbox_frame, selectmode=tk.SINGLE, width=30, height=10, font=("Helvetica", 12),
            bd=2, relief=tk.GROOVE, background="white", highlightbackground="gray"
        )

        # Bind events for mouse hover
        self.unsent_data_listbox.bind("<Enter>", lambda event: self.unsent_data_listbox.config(cursor="hand2"))
        self.unsent_data_listbox.bind("<Leave>", lambda event: self.unsent_data_listbox.config(cursor=""))

        # Bind the item click event to a function
        self.unsent_data_listbox.bind("<ButtonRelease-1>", self.on_listbox_click)

        self.unsent_data_listbox.grid(row=0, column=0, padx=10)

        # Scrollbar for Listbox
        scrollbar = tk.Scrollbar(listbox_frame, orient="vertical", command=self.unsent_data_listbox.yview)
        scrollbar.grid(row=0, column=1, sticky="ns")
        self.unsent_data_listbox.config(yscrollcommand=scrollbar.set)

        # Get the absolute path to the script directory
        script_dir = os.path.dirname(os.path.abspath(__file__))

        # Set the absolute path to the "unsent_data.json" file
        self.json_file_path = os.path.join(script_dir, "unsent_data.json")

        # Load Unsents Button
        load_unsents_button = tk.Button(master, text="Load Unsents", command=self.load_unsent_data, font=("Helvetica", 12))
        load_unsents_button.grid(row=3, column=0, pady=10)

        # Send Selected Unsents Button
        send_button = tk.Button(master, text="Send Selected Unsents", command=self.send_selected_unsent_data, font=("Helvetica", 12))
        send_button.grid(row=3, column=1, pady=10)

        # # Reload and Check Connection Button
        # reload_check_button = tk.Button(master, text="Reload and Check Connection", command=self.reload_and_check_connection, font=("Helvetica", 12))
        # reload_check_button.grid(row=3, column=2, pady=10)

        # Add a tooltip to the reload_check_button
        # ToolTip(reload_check_button, "Reload the unsent data and check the connection status")

    def center_window(self, event=None):
        # Recalculate the center position on resize or other events
        window_width = 600  # Set the desired width of your window
        window_height = 400  # Set the desired height of your window

        screen_width = self.master.winfo_screenwidth()
        screen_height = self.master.winfo_screenheight()

        x_position = (screen_width - window_width) // 2
        y_position = (screen_height - window_height) // 2

        self.master.geometry(f"{window_width}x{window_height}+{x_position}+{y_position}")

    def update_status_label(self):
        try:
            connection_result = connect_to_elis([])
            if connection_result:
                self.status_label_var.set("Status: Connected")
            else:
                self.status_label_var.set("Status: Not Connected")
                self.status_label.config(fg="red")
        except IndexError:
            self.status_label_var.set("Status: Connection to ELIS Failed!")
            self.status_label.config(fg="red")
        except Exception as e:
            self.status_label_var.set(f"Status: Error - Connection Failed ({str(e)})")
            self.status_label.config(fg="red")

    def load_unsent_data(self):
        try:
            with open(self.json_file_path, "r") as unsent_file:
                self.unsent_data_list = json.load(unsent_file)

            self.unsent_data_listbox.delete(0, tk.END)

            # Insert all items into the listbox
            for index, data in enumerate(self.unsent_data_list):
                if isinstance(data, list) and len(data) > 3 and isinstance(data[3], dict) and 'sampleId' in data[3]:
                    sample_id = data[3]['sampleId']
                    self.unsent_data_listbox.insert(tk.END, sample_id)
                    self.unsent_data_listbox.unhighlight_row(index)

                else:
                    print(f"Invalid data format: {data}")

            if not self.unsent_data_list:
                messagebox.showinfo("Info", "No unsent data available")
            else:
                messagebox.showinfo("Info", "Unsent data is loaded successfully!")
        except (json.decoder.JSONDecodeError, FileNotFoundError) as e:
            messagebox.showerror("Error", f"Error loading unsent_data.json: {e}")


    def on_listbox_click(self, event):
        index = self.unsent_data_listbox.nearest(event.y)
        self.unsent_data_listbox.toggle_highlight(index)

    def send_selected_unsent_data(self):
        selected_index = self.unsent_data_listbox.get_highlighted_index()

        if selected_index is not None and selected_index < len(self.unsent_data_list):
            try:
                selected_data_object = self.unsent_data_list[selected_index]

                # Convert the object to a list of dictionaries
                selected_data_list = [dict(element) for element in selected_data_object]

                connection_result = connect_to_elis(selected_data_list)

                if connection_result:
                    messagebox.showinfo("Success", "The result is sent to ELIS successfully")

                    # Remove the selected item from the Listbox display
                    self.unsent_data_listbox.delete(selected_index)

                    # Remove the selected item from the unsent_data_list
                    del self.unsent_data_list[selected_index]

                    # Update the unsent_data.json file after successful sending
                    with open(self.json_file_path, "w") as update_file:
                        json.dump(self.unsent_data_list, update_file, indent=2)
                else:
                    messagebox.showerror("Error", "Failed to establish connection to ELIS")
            except IndexError:
                messagebox.showerror("Error", "An error occurred: Index out of range")
        else:
            messagebox.showinfo("Info", "No unsent data selected")

    # def reload_and_check_connection(self):
    #     self.load_unsent_data()
    #     self.update_status_label()
    #     messagebox.showinfo("Info", "Connection status updated")

    def is_sample_id_present(self, sample_id):
        # Check if the sample ID is present in the unsent_data_list
        return any(data[3].get('sampleId') == sample_id for data in self.unsent_data_list)

class ToolTip:
    def __init__(self, widget, text):
        self.widget = widget
        self.text = text
        self.tooltip_window = None
        self.widget.bind("<Enter>", self.display_tooltip)
        self.widget.bind("<Leave>", self.remove_tooltip)

    def display_tooltip(self, event):
        x, y, _, _ = self.widget.bbox("insert")
        x += self.widget.winfo_rootx() + 25
        y += self.widget.winfo_rooty() + 20

        self.tooltip_window = tk.Toplevel(self.widget)
        self.tooltip_window.wm_overrideredirect(True)
        self.tooltip_window.wm_geometry(f"+{x}+{y}")

        label = tk.Label(self.tooltip_window, text=self.text, justify='left', background="#ffffe0", relief='solid', borderwidth=1)
        label.pack()

    def remove_tooltip(self, event):
        if self.tooltip_window:
            self.tooltip_window.destroy()

if __name__ == "__main__":
    root = tk.Tk()
    app = App(root)
    root.mainloop()
