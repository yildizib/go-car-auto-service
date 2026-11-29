import 'package:material_ui/material_ui.dart';
import '../ui_service/shell_controller.dart';
import 'shell.dart';
import 'localized_copy.dart';

/// Describes navigation only; the owning feature issue supplies real content.
class WorkflowDefinition {
  const WorkflowDefinition({required this.title, required this.steps});
  final String title;
  final List<String> steps;
}

class WorkflowScreen extends StatefulWidget {
  const WorkflowScreen(
      {super.key, required this.controller, required this.definition});
  final ShellController controller;
  final WorkflowDefinition definition;

  @override
  State<WorkflowScreen> createState() => _WorkflowScreenState();
}

class _WorkflowScreenState extends State<WorkflowScreen> {
  int current = 0;

  @override
  Widget build(BuildContext context) => Shell(
        controller: widget.controller,
        content: LayoutBuilder(builder: (context, constraints) {
          final steps = widget.definition.steps;
          final panel =
              Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Semantics(
                header: true,
                child: Text(widget.definition.title,
                    style: Theme.of(context).textTheme.headlineSmall)),
            Semantics(
                liveRegion: true,
                child: Text(steps[current],
                    style: Theme.of(context).textTheme.titleMedium)),
            Text(copy(context, Copy.workflowUnavailable)),
            if (constraints.maxWidth < 800)
              Wrap(children: [
                TextButton(
                    onPressed:
                        current == 0 ? null : () => setState(() => current--),
                    child: Text(copy(context, Copy.back))),
                TextButton(
                    onPressed: current == steps.length - 1
                        ? null
                        : () => setState(() => current++),
                    child: Text(copy(context, Copy.next))),
              ]),
          ]);
          if (constraints.maxWidth < 800) {
            return SingleChildScrollView(
                padding: const EdgeInsets.all(16), child: panel);
          }
          return Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            SizedBox(
                width: 220,
                child: ListView.builder(
                  itemCount: steps.length,
                  itemBuilder: (context, index) => ListTile(
                    title: Text(steps[index]),
                    selected: current == index,
                    onTap: () => setState(() => current = index),
                  ),
                )),
            Expanded(
                child:
                    Padding(padding: const EdgeInsets.all(24), child: panel)),
          ]);
        }),
      );
}
